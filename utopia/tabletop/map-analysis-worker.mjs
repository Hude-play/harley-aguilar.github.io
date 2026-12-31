import { detectMapGeometry } from "./map-analysis.mjs?v=atlas6";

self.addEventListener("message", ({ data: { image, width, height, sensitivity } }) => {
  self.postMessage(detectMapGeometry(image, width, height, sensitivity));
});
