import { render, symbol } from './draw.mjs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Writes into assets/ (or the folder given).
const out = process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), '..');
const BLUE = [0x17, 0x47, 0xc9], CORAL = [0xf2, 0x45, 0x2a], WHITE = [255, 255, 255];
const DY = 3;
const sym = symbol(WHITE, CORAL, WHITE);
render(`${out}/icon.png`, 1024, BLUE, sym, 1.12, DY);                 // iOS / generic: full square
render(`${out}/android-icon-foreground.png`, 1024, null, sym, 0.8, DY); // inside the adaptive safe circle
render(`${out}/android-icon-background.png`, 1024, BLUE, [], 1);
render(`${out}/android-icon-monochrome.png`, 1024, null, symbol(WHITE, WHITE, WHITE), 0.8, DY);
render(`${out}/splash-icon.png`, 1024, null, sym, 1, DY);             // on a blue splash background
render(`${out}/favicon.png`, 48, BLUE, sym, 1.12, DY);
