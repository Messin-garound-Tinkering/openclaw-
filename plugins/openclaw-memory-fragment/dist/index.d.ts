import type { OpenClawPluginApi } from 'openclaw/plugin-sdk/plugin-entry';
export declare function register(api: OpenClawPluginApi): void;
declare const _default: {
    id: string;
    name: string;
    description: string;
    register: typeof register;
};
export default _default;
