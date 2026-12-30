// The pictures of the screens that open when Raycast AI plays or offers music. Raycast shows an SVG as an image, and
// WebKit draws the text in it with line breaks. It draws no HTML image inside an SVG, so the covers are SVG images.

export type Look = { isDark: boolean; cover?: Cover };
// A data address, nothing while the cover loads, or null for music that has none.
export type Cover = string | null;
type Playing = { title: string; movement?: string; artists?: string; album?: string; zone: string; isMuted: boolean };
type Offered = { number: number; title: string; about?: string };

const escape = (text = "") =>
  text.replace(/[&<>"]/g, (sign) => `&#${sign.charCodeAt(0)};`).replace(/[\p{Cc}\uFFFE\uFFFF]/gu, " ");
const white = (opacity: number) => `rgba(255,255,255,${opacity})`;
const ink = (opacity: number) => `rgba(17,17,20,${opacity})`;

const NOTE = "M9 18V5l12-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0Zm12-2a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z";
const SPEAKER = `<rect x="3.5" y="1.8" width="9" height="12.4" rx="1.8"/><circle cx="8" cy="5.2" r=".4"/><circle cx="8" cy="10.2" r="2.2"/>`;

type Frame = {
  width: number;
  height: number;
  radius: number;
  cover: { x: number; y: number; size: number; radius: number };
  blur: number;
  // How strongly the scrim covers the glow at its beginning, in its middle and at its end, on light and on dark.
  scrim: { isDiagonal?: boolean; light: number[]; dark: number[] };
  text: { x: number; y: number; width: number; height: number };
};

// As wide as the window has room for. The action bar would hide the lower edge of a taller one.
const PLAYER: Frame = {
  width: 716,
  height: 332,
  radius: 14,
  cover: { x: 38, y: 36, size: 260, radius: 10 },
  blur: 68,
  scrim: { isDiagonal: true, light: [0.52, 0.68, 0.78], dark: [0.34, 0.52, 0.64] },
  text: { x: 332, y: 36, width: 346, height: 260 },
};
const TILE: Frame = {
  width: 228,
  height: 342,
  radius: 12,
  cover: { x: 8, y: 8, size: 212, radius: 8 },
  blur: 52,
  scrim: { light: [0.48, 0.7, 0.82], dark: [0.28, 0.56, 0.72] },
  text: { x: 12, y: 229, width: 204, height: 107 },
};

// The cover, blurred and enlarged, lights the ground behind the sharp one.
function draw({ width, height, radius, cover, blur, scrim, text }: Frame, look: Look, style: string, body: string) {
  const { isDark, cover: image } = look;
  const { x, y, size } = cover;
  const glow = Math.max(width, height) * 1.4;
  const box = `x="${x}" y="${y}" width="${size}" height="${size}" rx="${cover.radius}"`;
  const color = isDark ? "#0c0c10" : "#fff";
  const stops = (isDark ? scrim.dark : scrim.light).map(
    (opacity, index) => `<stop offset="${index / 2}" stop-color="${color}" stop-opacity="${opacity}"/>`,
  );
  const line = (opacity: number, dark: number) =>
    `fill="none" stroke="${isDark ? "#fff" : "#000"}" stroke-opacity="${isDark ? dark : opacity}"`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
<defs>
${image ? `<image id="art" href="${image}" width="${size}" height="${size}" preserveAspectRatio="xMidYMid slice"/>` : ""}
<clipPath id="card"><rect width="${width}" height="${height}" rx="${radius}"/></clipPath>
<clipPath id="cover"><rect ${box}/></clipPath>
<filter id="glow" x="-10%" y="-10%" width="120%" height="120%" color-interpolation-filters="sRGB"><feGaussianBlur stdDeviation="${blur}"/><feColorMatrix type="saturate" values="2.3"/></filter>
<filter id="shadow" x="-30%" y="-30%" width="160%" height="170%"><feGaussianBlur stdDeviation="${size / 16}"/></filter>
<linearGradient id="scrim" x2="${scrim.isDiagonal ? 1 : 0}" y2="${scrim.isDiagonal ? 0.4 : 1}">${stops.join("")}</linearGradient>
</defs>
<g clip-path="url(#card)">
<rect width="${width}" height="${height}" fill="${isDark ? "#141418" : "#e9e9ec"}"/>
${image ? `<g filter="url(#glow)"><use href="#art" transform="translate(${(width - glow) / 2} ${(height - glow) / 2}) scale(${glow / size})"/></g>` : ""}
<rect width="${width}" height="${height}" fill="url(#scrim)"/>
<rect x="${x}" y="${y + size / 18}" width="${size}" height="${size}" rx="${cover.radius}" fill-opacity="${isDark ? 0.5 : 0.24}" filter="url(#shadow)"/>
</g>
<rect ${box} fill="${isDark ? "#26262b" : "#f4f4f6"}"/>
${image ? `<g clip-path="url(#cover)"><use href="#art" x="${x}" y="${y}"/></g>` : ""}
${image === null ? `<path transform="translate(${x + size / 2 - size / 8} ${y + size / 2 - size / 8}) scale(${size / 96})" d="${NOTE}" stroke-width="1.2" stroke-linejoin="round" ${line(0.35, 0.45)}/>` : ""}
<rect x="${x + 0.5}" y="${y + 0.5}" width="${size - 1}" height="${size - 1}" rx="${cover.radius}" ${line(0.1, 0.2)}/>
<rect x=".5" y=".5" width="${width - 1}" height="${height - 1}" rx="${radius}" ${line(0.08, 0.16)}/>
<foreignObject x="${text.x}" y="${text.y}" width="${text.width}" height="${text.height}"><div xmlns="http://www.w3.org/1999/xhtml" class="text"><style>
:where(.text,.text *){box-sizing:border-box;margin:0}
.text{height:${text.height}px;display:flex;flex-direction:column;font-family:-apple-system,sans-serif;-webkit-font-smoothing:antialiased;overflow-wrap:anywhere;color:${isDark ? "#fff" : "#111114"}}
.cut{display:-webkit-box;-webkit-box-orient:vertical;overflow:hidden}
${style}
</style>${body}</div></foreignObject>
</svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
}

/** What plays, beside its cover. */
export function playerPicture({ title, movement, artists, album, zone, isMuted }: Playing, look: Look) {
  const tone = look.isDark ? white : ink;
  // A whole work with its key and number has to fit beside a cover, together with the movement and all its artists.
  const length = title.length + (movement?.length ?? 0);
  const size = length > 130 ? 20 : length > 85 ? 23 : 28;
  return draw(
    PLAYER,
    look,
    `.main{flex:1;min-height:0;display:flex;flex-direction:column;justify-content:center;gap:9px}
h1{font-size:${size}px;font-weight:700;line-height:1.16;letter-spacing:-.022em;-webkit-line-clamp:5}
h2{font-size:15px;font-weight:600;line-height:1.3;-webkit-line-clamp:2}
.artists{font-size:15px;line-height:1.4;color:${tone(look.isDark ? 0.82 : 0.72)};-webkit-line-clamp:2}
.album{font-size:12.5px;line-height:1.38;color:${tone(0.58)};-webkit-line-clamp:1}
.foot{display:flex;align-items:center;gap:7px;padding-top:12px;border-top:1px solid ${look.isDark ? white(0.18) : ink(0.12)};font-size:12.5px;font-weight:500;color:${tone(0.88)}}
.zone{-webkit-line-clamp:1}
.muted{flex:none;margin-left:auto;padding:2px 9px;border-radius:99px;font-size:11px;font-weight:600;background:${look.isDark ? white(0.18) : ink(0.09)}}`,
    `<div class="main"><h1 class="cut">${escape(title)}</h1>${movement ? `<h2 class="cut">${escape(movement)}</h2>` : ""}${
      artists ? `<p class="artists cut">${escape(artists)}</p>` : ""
    }${album && album !== title ? `<p class="album cut">${escape(album)}</p>` : ""}</div>
<div class="foot"><svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="${look.isDark ? "#fff" : "#111114"}" stroke-width="1.4">${SPEAKER}</svg><span class="zone cut">${escape(zone)}</span>${isMuted ? '<span class="muted">Muted</span>' : ""}</div>`,
  );
}

/** One of several recordings to choose from. */
export function offerPicture({ number, title, about }: Offered, look: Look) {
  const tone = look.isDark ? white : ink;
  return draw(
    TILE,
    look,
    `h1{font-size:12.5px;font-weight:600;line-height:1.24;letter-spacing:-.01em;-webkit-line-clamp:4;flex:none}
b{margin-right:5px;font-size:10.5px;font-weight:600;color:${tone(0.6)}}
p{margin-top:3px;font-size:10.5px;line-height:1.3;color:${tone(look.isDark ? 0.76 : 0.68)};-webkit-line-clamp:3}`,
    `<h1 class="cut"><b>${number}</b>${escape(title)}</h1>${about ? `<p class="cut">${escape(about)}</p>` : ""}`,
  );
}
