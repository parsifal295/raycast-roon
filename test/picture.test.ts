import assert from "node:assert/strict";
import { test } from "node:test";
import { offerPicture, playerPicture } from "../src/picture.ts";

const svgOf = (picture: string) => {
  const [head, data] = picture.split(",");
  assert.equal(head, "data:image/svg+xml;base64");
  return Buffer.from(data, "base64").toString();
};
const cover = "data:image/jpeg;base64,AAAA";
const playing = { title: 'Live <b> & "Best"', artists: "Tom & Ada", album: "Live" };

test("draws every name as text, because one wrong sign would leave the whole picture empty", () => {
  const svg = svgOf(playerPicture({ ...playing, movement: "I.\u0000 <Largo>" }, { isDark: false, cover }));
  for (const text of ["Live &#60;b&#62; &#38; &#34;Best&#34;", "I.  &#60;Largo&#62;", "Tom &#38; Ada"]) {
    assert.ok(svg.includes(`>${text}<`), text);
  }
  assert.doesNotMatch(svg, /&(?!#\d+;)/);
  assert.match(
    svgOf(offerPicture({ number: 2, title: "A & B", about: "<C>" }, { isDark: true, cover })),
    />2<\/b>A &#38; B<.*>&#60;C&#62;</,
  );
});

test("holds a cover once, and shows a note only where there is none", () => {
  const drawn = (image: string | null | undefined) => svgOf(playerPicture(playing, { isDark: true, cover: image }));
  assert.equal(drawn(cover).split(cover).length, 2);
  const isNote = (svg: string) => svg.includes("M9 18V5l12-2");
  assert.deepEqual(
    [cover, undefined, null].map((image) => isNote(drawn(image))),
    [false, false, true],
  );
});

test("names the album only when it says more", () => {
  const drawn = (more: object) => svgOf(playerPicture({ ...playing, ...more }, { isDark: false, cover }));
  assert.ok(drawn({}).includes(">Live</p>"));
  assert.ok(!drawn({ album: playing.title }).includes('class="album'));
  // Live radio can have neither artists nor an album, and then there is no line above an empty space.
  for (const album of [undefined, playing.title])
    assert.ok(!drawn({ artists: undefined, album }).includes('class="foot'));
});
