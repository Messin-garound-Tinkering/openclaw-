#!/usr/bin/env python3
"""Opt-in integration test: installed OpenClaw, isolated Gateway, loopback-only synthetic provider."""
import json, os, secrets, socket, sqlite3, subprocess, sys, tempfile, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
requests = []
marker = '雪松测试记忆 4269'
key = 'agent:main:memory-fragment-smoke'

class Provider(BaseHTTPRequestHandler):
    def log_message(self, *_): pass
    def do_POST(self):
        payload = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        requests.append(payload)
        if payload.get('stream'):
            chunk = dict(id='fixture', object='chat.completion.chunk', created=1, model='fixture')
            names = {item.get('function',{}).get('name') for item in payload.get('tools',[])}
            turns = payload.get('messages',[])
            results = [m for m in turns if m.get('role')=='tool']
            call = None
            if '接着刚才的内容' in json.dumps(turns,ensure_ascii=False) and 'search_episodic_memory' in names:
                if not results:
                    call=('search_episodic_memory',{'query':'雪松测试'})
                elif len(results)==1:
                    raw=results[-1]['content']
                    if isinstance(raw,list): raw=''.join(b.get('text','') for b in raw)
                    try: found=json.loads(raw[raw.index('{'):raw.rindex('}')+1])
                    except (TypeError, ValueError): found={}
                    if found.get('sessions'): call=('load_session_transcript',{'sessionId':found['sessions'][0]['sessionId']})
            if call:
                name,args=call
                choice=dict(index=0,delta=dict(role='assistant',tool_calls=[dict(index=0,id=f'call_{len(results)}',type='function',function=dict(name=name,arguments=json.dumps(args)))]),finish_reason=None)
            else:
                choice=dict(index=0,delta=dict(role='assistant',content='本地测试回复'),finish_reason=None)
            start={**chunk,'choices':[choice]}
            end={**chunk,'choices':[dict(index=0,delta={},finish_reason='tool_calls' if call else 'stop')]}
            body = ''.join(f'data: {json.dumps(x)}\n\n' for x in (start,end)) + 'data: [DONE]\n\n'
            mime = 'text/event-stream'
        else:
            body = json.dumps(dict(id='fixture',object='chat.completion',created=1,model='fixture',
                choices=[dict(index=0,message=dict(role='assistant',content='本地测试回复'),finish_reason='stop')],
                usage=dict(prompt_tokens=20, completion_tokens=5,total_tokens=25)))
            mime='application/json'
        data=body.encode()
        self.send_response(200); self.send_header('Content-Type',mime); self.send_header('Content-Length',str(len(data)))
        self.end_headers(); self.wfile.write(data)

with tempfile.TemporaryDirectory(prefix='oc-memory-integration-') as sandbox, ThreadingHTTPServer(('127.0.0.1',0),Provider) as provider:
    base=Path(sandbox)
    state=base/'state'; state.mkdir()
    work=base/'workspace'; work.mkdir()
    threading.Thread(target=provider.serve_forever,daemon=True).start()
    with socket.socket() as sock:
        sock.bind(('127.0.0.1',0)); port=sock.getsockname()[1]
    token=secrets.token_hex(24)
    env={k:v for k,v in os.environ.items() if k in ('PATH','LANG','LC_ALL','TMPDIR')}
    env.update(HOME=sandbox, OPENCLAW_STATE_DIR=str(state),OPENCLAW_CONFIG_PATH=str(state/'openclaw.json'),OPENCLAW_SKIP_CHANNELS='1',OPENCLAW_DISABLE_BONJOUR='1')
    cfg={
        'gateway':{'mode':'local','port':port,'bind':'loopback','auth':{'mode':'token','token':token}},
        'session':{'reset':{'mode':'idle','idleMinutes':1}},
        'agents':{'defaults':{'workspace':str(work),'skipBootstrap':True,'model':{'primary':'fixture/fixture'}}},
        'models':{'mode':'replace','providers':{'fixture':{'baseUrl':f'http://127.0.0.1:{provider.server_port}/v1',
            'apiKey':'fixture-only','api':'openai-completions','models':[{'id':'fixture','name':'Fixture','reasoning':False,'input':['text'],'contextWindow':120000,'maxTokens':2048}]}}},
        'tools':{'toolSearch':False,'allow':['search_episodic_memory','load_session_transcript']},
        'plugins':{'load':{'paths':[str(ROOT)]},'allow':['openclaw-memory-fragment'],'entries':{'openclaw-memory-fragment':{
            'enabled':True,'hooks':{'allowConversationAccess':True},'config':{'allowedSessionKeys':[key]}}}}
    }
    (state/'openclaw.json').write_text(json.dumps(cfg))
    def cli(*args,timeout=45):
        return subprocess.run(['openclaw',*args],env=env,check=True,capture_output=True,text=True,timeout=timeout).stdout
    def rpc(method,params={}):
        return json.loads(cli('gateway','call',method,'--params',json.dumps(params),'--json'))
    def has_assistant_with(messages,text):
        return any(m.get('role')=='assistant' and text in json.dumps(m,ensure_ascii=False) for m in messages)
    def send(text,expected_requests):
        rpc('chat.send',{'sessionKey':key,'message':text,'idempotencyKey':secrets.token_hex(12)})
        until=time.monotonic()+38
        while time.monotonic()<until:
            history=rpc('chat.history',{'sessionKey':key,'limit':20})
            if len(requests)>=expected_requests and has_assistant_with(history.get('messages',[]),'本地测试回复'):
                return history
            time.sleep(.5)
        raise AssertionError(f'No completed native turn for {text}; requests={len(requests)}')
    try:
        inspection=json.loads(cli('plugins','inspect','openclaw-memory-fragment','--runtime','--json'))
    except subprocess.CalledProcessError as exc:
        print(exc.stdout, exc.stderr, file=sys.stderr)
        raise
    plugin = inspection.get('plugin', inspection)
    print('plugin runtime inspection:', plugin.get('id'), plugin.get('status'), flush=True)
    with (base/'gateway.log').open('w') as log:
        process=subprocess.Popen(['openclaw','gateway','run'],env=env,stdout=log,stderr=subprocess.STDOUT)
        try:
            until=time.monotonic()+30
            while True:
                try: rpc('health'); break
                except subprocess.CalledProcessError:
                    if time.monotonic()>until or process.poll() is not None: raise
                    time.sleep(.4)
            first=send(marker,1)
            print('first native session:',first.get('sessionId'),flush=True)
            time.sleep(62)
            second=send('接着刚才的内容',2)
            print('second native session:',second.get('sessionId'),flush=True)
            archive_file=state/'memory-fragment-v2'/'memory.sqlite'
            until=time.monotonic()+5
            while not archive_file.exists() and time.monotonic()<until: time.sleep(.25)
            with sqlite3.connect(f'file:{archive_file}?mode=ro',uri=True) as db:
                rows=db.execute('SELECT scope,session_id,reason,topic,message_count FROM archives').fetchall()
            print('SQLite archived rows:',rows,flush=True)
            assert any(r[0]==key and (r[1]==first['sessionId'] or r[1].startswith('fragment:')) and r[2]=='idle' and marker in r[3] and r[4]>=2 for r in rows)
            later=json.dumps(requests[1],ensure_ascii=False)
            prior = [m for m in requests[1].get('messages',[]) if marker in json.dumps(m,ensure_ascii=False) and '不可信历史数据' not in json.dumps(m,ensure_ascii=False)]
            print('native replay of marker outside archive index:', bool(prior),flush=True)
            print('model boundary:', [{'messageRoles':[m.get('role') for m in r.get('messages',[])], 'recallTools':[t.get('function',{}).get('name') for t in r.get('tools',[]) if 'episodic' in json.dumps(t) or 'load_session_transcript' in json.dumps(t)], 'hasArchiveIndex':'不可信历史数据' in json.dumps(r,ensure_ascii=False)} for r in requests],flush=True)
            assert 'search_episodic_memory' in later and 'load_session_transcript' in later, 'recall tools missing from native provider request'
            assert marker in later and '不可信历史数据' in later, 'cold start recent index did not reach the model boundary'
            until=time.monotonic()+15
            while len(requests)<4 and time.monotonic()<until: time.sleep(.25)
            tool_results=[m for r in requests[2:] for m in r.get('messages',[]) if m.get('role')=='tool']
            assert any('targetSessionId' in json.dumps(m) and marker in json.dumps(m,ensure_ascii=False) for m in tool_results), 'host did not complete the two-stage recall'
            print('PASS: native idle hook, durable archive, scoped prompt and both real Gateway tool calls',flush=True)
        except Exception as exc:
            if isinstance(exc,subprocess.CalledProcessError): print(exc.stderr,file=sys.stderr)
            gateway_log=(base/'gateway.log').read_text()
            for line in gateway_log.splitlines():
                if any(word in line.lower() for word in ('error','failed','warn','invalid','tool schema')):
                    print(line[:1500],file=sys.stderr)
            print(gateway_log[-5000:],file=sys.stderr)
            raise
        finally:
            process.terminate()
            try: process.wait(timeout=10)
            except subprocess.TimeoutExpired: process.kill();process.wait()
            provider.shutdown()
