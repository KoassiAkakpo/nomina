// Le build « lite » d'exifr n'a pas de types à lui : ce sont ceux du paquet.
declare module 'exifr/dist/lite.esm.mjs' {
  export { default } from 'exifr'
}
