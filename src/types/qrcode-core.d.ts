// only the encoder of the qrcode package: its main file also brings the PNG writer into the Worker (Qr.tsx draws the SVG itself)
declare module 'qrcode/lib/core/qrcode' { export { create } from 'qrcode'; }
