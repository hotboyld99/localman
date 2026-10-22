/** Vite `?raw` imports (the sandbox prelude is loaded as source text). */
declare module '*?raw' {
  const source: string;
  export default source;
}
