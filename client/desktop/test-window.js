// window.js: where the window opens, and which frame each system gets.
const assert = require("node:assert/strict");
const { placeFor, hasMaterial, frame, BAR } = require("./window");
const one = [{ x: 0, y: 0, width: 1920, height: 1040 }], two = [...one, { x: 1920, y: 0, width: 1920, height: 1040 }];

assert.deepEqual(placeFor(null, one), { width: 1360, height: 880 }, "the first time: the usual size, centred by the system");
assert.deepEqual(placeFor({ x: 2100, y: 50, width: 1200, height: 800 }, two), { x: 2100, y: 50, width: 1200, height: 800 }, "as it was left, on the second monitor");
assert.deepEqual(placeFor({ x: 2100, y: 50, width: 1200, height: 800 }, one), { width: 1200, height: 800 }, "that monitor is gone: same size, on a screen");
assert.deepEqual(placeFor({ x: 100, y: -500, width: 1200, height: 800 }, one), { width: 1200, height: 800 }, "its bar would be out of reach above the screen");
assert.deepEqual(placeFor({ x: 10, y: 10, width: 5, height: 5 }, one), { x: 10, y: 10, width: 640, height: 540 }, "never smaller than the least");
assert.deepEqual(placeFor({ width: "x" }, one), { width: 1360, height: 880 }, "a damaged file is ignored");
assert.equal(hasMaterial("win32", "10.0.26300"), true);
assert.equal(hasMaterial("win32", "10.0.19045"), false, "Windows 10 has no Mica");
assert.equal(hasMaterial("linux", "6.8.0"), false);
const win = frame(true, { platform: "win32", material: true });
assert.equal(win.titleBarStyle, "hidden"); assert.equal(win.titleBarOverlay.height, BAR); assert.equal(win.backgroundMaterial, "mica"); assert.equal(win.show, false);
assert.equal(frame(true, { platform: "darwin" }).titleBarOverlay, undefined);
assert.notEqual(frame(true, { platform: "win32" }).backgroundColor, frame(false, { platform: "win32" }).backgroundColor);
console.log("Window: opens where it was left, and has the right frame.");
