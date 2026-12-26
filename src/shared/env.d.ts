/** True only in builds made with DOMNOTE_TEST=1. */
declare const __DOMNOTE_TEST__: boolean;

/** A stylesheet as text, for the shadow root on the page. */
declare module '*.css?inline' {
  const text: string;
  export default text;
}
