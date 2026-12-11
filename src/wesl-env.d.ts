declare module '*.wesl?static' {
  const wgsl: string;
  export default wgsl;
}

declare module '*.wesl?reflect' {
  import type { WgslBindingInfo, WgslEntryPointInfo, WgslStructLayout } from 'ranlexer/wgsl';

  export const code: string;
  export const structs: Record<string, WgslStructLayout>;
  export const bindings: WgslBindingInfo[];
  export const entryPoints: WgslEntryPointInfo[];
  const reflected: {
    code: string;
    structs: Record<string, WgslStructLayout>;
    bindings: WgslBindingInfo[];
    entryPoints: WgslEntryPointInfo[];
  };
  export default reflected;
}
