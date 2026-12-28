import { EventEmitter } from 'node:events';

// "log" and "deployment" events, forwarded to the browser by index.js
export default new EventEmitter();
