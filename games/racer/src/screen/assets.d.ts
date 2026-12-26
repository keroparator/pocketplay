/** Vite görsel importları: derlemede adı hash'li dosyanın adresi. */
declare module '*.jpg' {
  const url: string;
  export default url;
}
