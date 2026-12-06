// [Ember] esbuild loads .css as text (scripts/build.mjs), for the panel's shadow root.
declare module '*.css' {
  const css: string;
  export default css;
}
