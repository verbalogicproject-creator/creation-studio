import { spectrum } from "./analysis.mjs";
let mode = 0, frozen = false;
let previous = null;
self.onmessage = ({ data }) => {
  if (data.config) { mode = data.mode; frozen = data.frozen; previous = null; return; }
  if (frozen) return;
  const pre = spectrum(data.channels[0], data.channels[1], mode);
  const post = spectrum(data.channels[2], data.channels[3], mode);
  if (previous && previous.pre.length === pre.length) {
    for (let i = 0; i < pre.length; i++) {
      pre[i] = Math.max(pre[i], previous.pre[i] - 1.4);
      post[i] = Math.max(post[i], previous.post[i] - 1.4);
    }
  }
  previous = { pre: pre.slice(), post: post.slice() };
  self.postMessage({ pre, post, sr: data.sr }, [pre.buffer, post.buffer]);
};
