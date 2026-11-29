/** Vite: import av filer som URL (t.ex. pdf.js-workern). */
declare module '*?url' {
  const src: string
  export default src
}
