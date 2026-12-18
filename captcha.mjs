// Draws a distorted captcha code image (PNG buffer). Nothing about the answer is in the file name or text.
import { createCanvas } from "@napi-rs/canvas";
import { randomInt } from "node:crypto";
import { FONT } from "./font.mjs";

const ALPHABET = "ACDEFHJKLMNPRTUVWXY34679"; // no look-alikes (0/O, 1/I, 5/S, 2/Z, 8/B)
const rand = (a, b) => a + Math.random() * (b - a);

export function newCode(len = 5) {
  let s = ""; for (let i = 0; i < len; i++) s += ALPHABET[randomInt(ALPHABET.length)];
  return s;
}

export function drawCaptcha(code) {
  const W = 420, H = 150;
  const cv = createCanvas(W, H), g = cv.getContext("2d");
  // background
  const bg = g.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, "#14060a"); bg.addColorStop(1, "#2a0b10");
  g.fillStyle = bg; g.fillRect(0, 0, W, H);
  // noise dots
  for (let i = 0; i < 900; i++) {
    g.fillStyle = `rgba(${randomInt(120, 255)},${randomInt(60, 200)},${randomInt(40, 120)},${rand(0.08, 0.35)})`;
    g.fillRect(rand(0, W), rand(0, H), rand(1, 3), rand(1, 3));
  }
  // decoy letters in the background
  g.font = `bold 30px ${FONT}`;
  for (let i = 0; i < 10; i++) {
    g.save(); g.translate(rand(0, W), rand(20, H)); g.rotate(rand(-0.8, 0.8));
    g.fillStyle = `rgba(200,170,90,${rand(0.06, 0.14)})`; g.fillText(ALPHABET[randomInt(ALPHABET.length)], 0, 0); g.restore();
  }
  // the code
  const step = (W - 60) / code.length;
  for (let i = 0; i < code.length; i++) {
    g.save();
    g.translate(35 + i * step + rand(-6, 6), H / 2 + rand(-14, 14));
    g.rotate(rand(-0.45, 0.45));
    g.transform(1, rand(-0.25, 0.25), rand(-0.3, 0.3), 1, 0, 0);
    const size = randomInt(52, 70);
    g.font = `bold ${size}px ${FONT}`;
    g.textBaseline = "middle";
    g.lineWidth = 3; g.strokeStyle = "rgba(0,0,0,0.85)"; g.strokeText(code[i], 0, 0);
    const c = g.createLinearGradient(0, -size / 2, 0, size / 2);
    c.addColorStop(0, "#f0cf7a"); c.addColorStop(1, "#b4782a");
    g.fillStyle = c; g.fillText(code[i], 0, 0);
    g.restore();
  }
  // wavy lines through the text
  for (let k = 0; k < 4; k++) {
    g.beginPath();
    const y0 = rand(30, H - 30), amp = rand(8, 22), freq = rand(0.015, 0.04), ph = rand(0, 6.28);
    for (let x = 0; x <= W; x += 6) { const y = y0 + Math.sin(x * freq + ph) * amp; x ? g.lineTo(x, y) : g.moveTo(x, y); }
    g.strokeStyle = k % 2 ? `rgba(170,20,20,${rand(0.5, 0.8)})` : `rgba(230,190,110,${rand(0.35, 0.6)})`;
    g.lineWidth = rand(2, 4); g.stroke();
  }
  return cv.toBuffer("image/png");
}
