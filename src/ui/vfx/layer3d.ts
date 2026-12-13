// Everything that needs Three.js, in one module. The battle view loads it with a dynamic import, so three.js
// (about half of the code) is not part of the first download: the game starts on the 2D canvas effects and
// upgrades to the WebGL layers a moment later, or never on devices without WebGL.
export { Vfx3D } from "./vfx3d";
export { LiveSpriteStage } from "./live-sprite";
export * from "./recipes3d";
export { artifactDescent, preloadArtifacts, artifactReady, ascension, finisherFx, omenFx3D } from "./cinema3d";
