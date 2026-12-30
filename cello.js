// The cello on the front page. Press on it and draw the bow from side to side:
// it plays the start of the Prelude from Bach's first Cello Suite, one note
// after another for as long as the bow moves, louder the faster it goes. Stop
// and it waits there. The button bows by itself.
//
// The strings' places come from `./run_flat.sh --play --site-shot`, as
// fractions of img/cello.webp. The notes are the game's own recordings, cut
// into one file by make_song.py.

const BRIDGE_Y = 0.6053;
const NUT_Y = -0.1188;
const STRINGS = [
	{ bridge: 0.43, nut: 0.473, width: 0.0088, swing: 0.0105 }, // C
	{ bridge: 0.4757, nut: 0.491, width: 0.0074, swing: 0.009 }, // G
	{ bridge: 0.5243, nut: 0.509, width: 0.006, swing: 0.0078 }, // D
	{ bridge: 0.57, nut: 0.527, width: 0.0046, swing: 0.0066 }, // A
];
// What is in sound/notes.wav, a slot each: the note, and the string it is on.
const SLOT = 1.2;
const NOTES = [["E2", 0], ["G2", 1], ["A2", 1], ["B2", 1], ["C#3", 1], ["D3", 2], ["E3", 2],
	["F#3", 2], ["G3", 2], ["A3", 3], ["B3", 3], ["C4", 3], ["C#4", 3], ["D4", 3]];
// J. S. Bach, Cello Suite No. 1 in G major, Prelude, bars 1 to 10. The last
// bar leads back to the first. Eight notes to half a bar.
const SONG = `
	G2 D3 B3 A3 B3 D3 B3 D3    G2 D3 B3 A3 B3 D3 B3 D3
	G2 E3 C4 B3 C4 E3 C4 E3    G2 E3 C4 B3 C4 E3 C4 E3
	G2 F#3 C4 B3 C4 F#3 C4 F#3    G2 F#3 C4 B3 C4 F#3 C4 F#3
	G2 G3 B3 A3 B3 G3 B3 G3    G2 G3 B3 A3 B3 G3 B3 F#3
	G2 E3 B3 A3 B3 G3 F#3 G3    E3 G3 F#3 G3 B2 D3 C#3 B2
	C#3 G3 A3 G3 A3 G3 A3 G3    C#3 G3 A3 G3 A3 G3 A3 G3
	F#3 A3 D4 C#4 D4 A3 G3 A3    F#3 A3 G3 A3 D3 F#3 E3 D3
	E2 B2 G3 F#3 G3 B2 G3 B2    E2 B2 G3 F#3 G3 B2 G3 B2
	E2 C#3 D3 E3 D3 C#3 B2 A2    G3 F#3 E3 D4 C#4 B3 A3 G3
	F#3 E3 D3 D4 A3 D4 F#3 A3    D3 E3 F#3 A3 G3 F#3 E3 D3
`.trim().split(/\s+/).map((name) => NOTES.findIndex((note) => note[0] === name));
const STEP = 0.225; // Seconds a note lasts.
const LEAN = 1.3; // The first note of each eight is held this much longer.
const PAUSE = 0.25; // Seconds the bow may stand still, at a turn, before the song waits.
const FULL_SPEED = 0.9; // Picture widths per second for the loudest note.
const BOW_LENGTH = 1.25; // In picture widths.
// The strings lie on a curve, so each needs its own angle of the bow: the hand,
// on the left as seen from the front, is low for the C and high for the A.
const TILT = 0.15; // Radians from one string to the next.
const TILT_PACE = 9; // How fast it swings there; it eases in and out.
const TILT_AHEAD = 0.22; // Seconds it starts before the note, as the swing takes time.

const hero = document.querySelector(".hero");
const cello = hero.querySelector(".cello");
const canvas = cello.querySelector("canvas");
const pen = canvas.getContext("2d");
const hint = hero.querySelector(".play p");
const button = hero.querySelector(".play button");
const calm = matchMedia("(prefers-reduced-motion: reduce)");

const levels = STRINGS.map(() => 0); // How hard each string is sounding, 0 to 1.
const bow = { x: 0.62, y: 0.545, speed: 0, moved: 0, string: 1.5, aim: 1.5 }; // Between strings 1 and 2.
let alone = false; // The button's own bowing.
let held = false;
let byTouch = matchMedia("(pointer: coarse)").matches; // A finger, not a mouse.
let last = null; // The pointer's last place and time.
let audio = null;
let bowGain = null; // How hard the bow plays, over every note.
let notes = null; // The recordings, once loaded.
let songPlace = 0;
let nextTime = 0; // When the next note starts, by the audio clock.
let sounding = null; // The note that ends when the next one starts.
let coming = []; // Strings of notes that have been scheduled: { time, string }.
let string = -1; // The string that sounds now.
let running = false;
let before = 0;

// ---------------------------------------------------------------- sound

// Fetched ahead, so that the first stroke finds it there.
const file = fetch("sound/notes.wav").then((answer) => {
	if (!answer.ok) throw new Error(`sound/notes.wav: ${answer.status}`);
	return answer.arrayBuffer();
});
file.catch(() => {}); // Told to the visitor when they play.

// Browsers allow sound only from inside certain events. A mouse's press is one,
// a finger's is not: Android waits until it lifts, and an iPhone wants a tap, not
// a stroke. So this is called at both ends of a touch, and `resume` right away,
// not after waiting for the notes: by then an iPhone has forgotten the tap.
function startSound() {
	if (!audio) {
		// Else an iPhone's silent switch also silences the cello.
		if (navigator.audioSession) navigator.audioSession.type = "playback";
		audio = new (window.AudioContext || window.webkitAudioContext)();
		audio.addEventListener("statechange", tellHint);
		bowGain = audio.createGain();
		bowGain.gain.value = 0;
		const limiter = audio.createDynamicsCompressor();
		bowGain.connect(limiter).connect(audio.destination);
		file.then((data) => audio.decodeAudioData(data)).then((buffer) => { notes = buffer; }).catch(noSound);
	}
	// Refused or left waiting when it is too early: the next event tries again.
	if (audio.state !== "running") audio.resume().catch(() => {});
}

// By finger the first stroke is silent, so say what to do about it.
function tellHint() {
	let words = hint.textContent;
	if (audio && audio.state === "running") words = "Draw the bow from side to side. It plays Bach.";
	else if (held && byTouch) words = "No sound yet: tap the cello once, then bow again.";
	else if (byTouch) words = "Tap the cello once to turn on the sound, then draw the bow from side to side. It plays Bach.";
	if (hint.textContent !== words) hint.textContent = words;
}

// Starts song note `index` at `time` and ends `before` there, as in a slur:
// both are ramped over the same few hundredths of a second.
function playNote(context, output, buffer, index, time, before) {
	const source = context.createBufferSource();
	const gain = context.createGain();
	const first = index % 8 === 0;
	source.buffer = buffer;
	source.connect(gain).connect(output);
	gain.gain.setValueAtTime(0, time);
	gain.gain.linearRampToValueAtTime(first ? 1.15 : 0.9, time + 0.03);
	// A little into the recording, past the slowest part of its attack.
	source.start(time, SONG[index] * SLOT + 0.04, SLOT - 0.05);
	if (before) {
		before.gain.gain.setTargetAtTime(0, time, 0.025);
		before.source.stop(time + 0.25);
	}
	return { source, gain, length: STEP * (first ? LEAN : 1) };
}

// Keeps the next notes scheduled a little ahead, while the bow moves.
function keepPlaying() {
	const now = audio.currentTime;
	if (nextTime < now) nextTime = now + 0.01;
	while (nextTime < now + 0.12) {
		sounding = playNote(audio, bowGain, notes, songPlace, nextTime, sounding);
		coming.push({ time: nextTime, string: NOTES[SONG[songPlace]][1] });
		nextTime += sounding.length;
		songPlace = (songPlace + 1) % SONG.length;
	}
}

// ---------------------------------------------------------------- bowing

function place(event) {
	const box = cello.getBoundingClientRect();
	return { x: (event.clientX - box.left) / box.width, y: (event.clientY - box.top) / box.height, time: performance.now() };
}

function stringX(string, y) {
	return string.bridge + (string.nut - string.bridge) * (BRIDGE_Y - y) / (BRIDGE_Y - NUT_Y);
}

// The bow plays between the bridge and the end of the fingerboard.
function bowHeight(y) {
	return Math.min(Math.max(y, 0.505), 0.588);
}

cello.addEventListener("pointerdown", (event) => {
	if (event.button !== 0) return;
	startSound();
	cello.setPointerCapture(event.pointerId);
	setAlone(false);
	held = true;
	byTouch = event.pointerType !== "mouse";
	last = place(event);
	bow.x = last.x;
	bow.y = bowHeight(last.y);
	bow.speed = 0;
	bow.moved = -Infinity;
	run();
});

cello.addEventListener("pointermove", (event) => {
	if (alone) return;
	const point = place(event);
	if (held && last) {
		const seconds = Math.max((point.time - last.time) / 1000, 0.004);
		const speed = Math.abs(point.x - last.x) / seconds;
		if (speed > 0.05) {
			bow.moved = point.time;
			if (audio.state !== "running") tellHint();
		}
		bow.speed += (speed - bow.speed) * 0.35;
	}
	bow.x = point.x;
	bow.y = bowHeight(point.y);
	last = point;
	run();
});

function release() {
	held = false;
	run();
}
cello.addEventListener("pointerup", release);
cello.addEventListener("pointercancel", release);
// The ends of a touch that count as the visitor's wish to hear something.
for (const name of ["pointerup", "touchend", "click"]) cello.addEventListener(name, startSound);

function setAlone(on) {
	alone = on;
	button.textContent = on ? "Stop" : "Play it for me";
}

button.addEventListener("click", () => {
	setAlone(!alone);
	bow.y = 0.55;
	startSound();
	run();
});

// A hidden page gets no frames, so a sounding note would hang.
document.addEventListener("visibilitychange", () => {
	if (!document.hidden) return;
	setAlone(false);
	held = false;
	if (audio) audio.suspend();
});

function noSound(error) {
	console.error(error);
	setAlone(false);
	hint.textContent = "The sound did not load. Reload the page to try again.";
}

// ---------------------------------------------------------------- each frame

function run() {
	if (running) return;
	running = true;
	before = performance.now();
	requestAnimationFrame(frame);
}

function frame(now) {
	const delta = Math.min((now - before) / 1000, 0.25);
	before = now;
	const bowing = alone || (held && now - bow.moved < PAUSE * 1000);
	const ready = notes && audio.state === "running";
	let strength = 0;
	if (alone && ready) {
		// One bow to every eight notes, turning where the eight turn.
		const eights = (songPlace + (audio.currentTime - nextTime) / STEP) / 8;
		bow.x += (0.68 + 0.3 * Math.cos(eights * Math.PI) - bow.x) * (1 - Math.exp(-delta * 10));
		strength = 0.8;
	} else if (bowing) {
		// Never silent at a turn of the bow: the song goes on through it.
		strength = 0.4 + 0.6 * Math.min(1, bow.speed / FULL_SPEED);
	}
	if (ready) {
		if (bowing) keepPlaying();
		bowGain.gain.setTargetAtTime(strength * 1.7, audio.currentTime, strength ? 0.04 : 0.09);
		while (coming.length && coming[0].time <= audio.currentTime) string = coming.shift().string;
	}
	if (ready && bowing && !calm.matches) {
		const soon = nextTime - audio.currentTime <= TILT_AHEAD ? songPlace : songPlace + SONG.length - 1;
		bow.aim += (NOTES[SONG[soon % SONG.length]][1] - bow.aim) * (1 - Math.exp(-delta * TILT_PACE));
		bow.string += (bow.aim - bow.string) * (1 - Math.exp(-delta * TILT_PACE));
	}
	levels.forEach((level, index) => {
		const goal = ready && index === string ? strength : 0;
		levels[index] = level + (goal - level) * (1 - Math.exp(-delta * (goal > level ? 30 : 9)));
		if (goal === 0 && levels[index] < 0.003) levels[index] = 0;
	});
	draw(now);
	running = held || alone || levels.some((level) => level > 0);
	if (running) requestAnimationFrame(frame);
}

// ---------------------------------------------------------------- drawing

function resize() {
	const box = canvas.getBoundingClientRect();
	const scale = Math.min(devicePixelRatio || 1, 2);
	canvas.width = Math.round(box.width * scale);
	canvas.height = Math.round(box.height * scale);
	draw(performance.now());
}

function draw(now) {
	// One unit is the width of the cello's picture, which starts 60% in
	// (style.css): room for the bow on both sides.
	const unit = canvas.width / 2.2;
	const height = canvas.height;
	pen.setTransform(1, 0, 0, 1, 0, 0);
	pen.clearRect(0, 0, canvas.width, height);
	pen.translate(unit * 0.6, 0);
	pen.lineCap = "round";
	STRINGS.forEach((string, index) => drawString(string, levels[index], now, unit, height));
	drawBow(unit, height);
}

function drawString(string, level, now, unit, height) {
	const top = -0.01;
	const swing = calm.matches ? 0 : string.swing * level;
	// A sounding string is a blur: a few faint copies across its swing.
	const copies = swing > 0.0004 ? 7 : 1;
	for (let copy = 0; copy < copies; copy++) {
		const offset = copies === 1 ? 0 : Math.sin(now * 0.05 + (copy / copies) * Math.PI * 2) * swing;
		pen.beginPath();
		for (let step = 0; step <= 24; step++) {
			const y = BRIDGE_Y + (top - BRIDGE_Y) * (step / 24);
			const along = (BRIDGE_Y - y) / (BRIDGE_Y - NUT_Y);
			const x = stringX(string, y) + offset * Math.sin(Math.PI * along);
			if (step) pen.lineTo(x * unit, y * height);
			else pen.moveTo(x * unit, y * height);
		}
		pen.lineWidth = string.width * unit;
		pen.globalAlpha = copies === 1 ? 1 : 0.3;
		pen.strokeStyle = level > 0.05 ? "#ffe9ae" : "#cdbf9f";
		pen.stroke();
		if (copies === 1) {
			// The light along one side of a resting string.
			pen.lineWidth = string.width * unit * 0.3;
			pen.strokeStyle = "#f7ecd2";
			pen.stroke();
		}
	}
	pen.globalAlpha = 1;
}

function drawBow(unit, height) {
	const half = (BOW_LENGTH / 2) * unit;
	// Turned about the place where it lies on the string.
	const low = Math.min(Math.floor(bow.string), STRINGS.length - 2);
	const from = stringX(STRINGS[low], bow.y);
	const pivot = from + (stringX(STRINGS[low + 1], bow.y) - from) * (bow.string - low);
	const middle = (pivot - bow.x) * unit; // From the pivot, toward the hand.
	const left = middle - half;
	const right = middle + half;
	const y = 0;
	const thick = 0.011 * unit;
	pen.save();
	pen.translate(pivot * unit, bow.y * height);
	pen.rotate((bow.string - 1.5) * TILT);
	pen.scale(-1, 1); // Drawn with the hand on the right, seen on the left.
	pen.shadowColor = "rgb(20 6 2 / 0.5)";
	pen.shadowBlur = 0.02 * unit;
	pen.shadowOffsetY = 0.02 * unit;
	// Hair, then the stick above it, the frog in the right hand, the tip.
	pen.fillStyle = "#fbe6ad";
	pen.fillRect(left + 0.02 * unit, y, right - left - 0.1 * unit, thick);
	pen.shadowColor = "transparent";
	pen.beginPath();
	pen.moveTo(left, y - thick * 1.7);
	pen.quadraticCurveTo(middle, y - thick * 0.7, right, y - thick * 2.1);
	pen.lineWidth = thick * 0.95;
	pen.strokeStyle = "#4a1a0e";
	pen.stroke();
	pen.fillStyle = "#4a1a0e";
	pen.beginPath();
	pen.moveTo(left - thick * 0.4, y - thick * 2.2);
	pen.lineTo(left + 0.03 * unit, y - thick * 1.4);
	pen.lineTo(left + 0.024 * unit, y + thick);
	pen.closePath();
	pen.fill();
	pen.fillStyle = "#17100c";
	pen.fillRect(right - 0.11 * unit, y - thick * 1.7, 0.075 * unit, thick * 3);
	pen.restore();
}

hero.classList.add("playable");
tellHint();
new ResizeObserver(resize).observe(canvas);
