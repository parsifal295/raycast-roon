import type { Tool } from "@raycast/api";
import { advised, inList, inRoom, knownZone } from "../ai";
import { checkVolume, volumeLabel } from "../view";
import { adjustable, mute, setVolume, stepVolume } from "../volume";

type Input = {
  /** "up" and "down" go a few steps from where it is. "set" goes to an exact level. */
  change: "up" | "down" | "mute" | "unmute" | "set";
  /** Only for "up" and "down": how many steps, from 1 to 5. Left out it is 3, which is "a bit". One step is hard to hear. */
  steps?: number;
  /** Only for "set": the level on the scale that get-zones shows for the zone, such as 40, or -20 for decibels. It is not a percentage. */
  level?: number;
  /** The exact name of a zone from get-zones. If the user named no room, leave it out and do not guess one. Only "set" always needs it: then take the zone with isCurrent, unless a note says to ask. */
  zone?: string;
};

/** Changes the volume of a zone, or mutes it. */
export default async function changeVolume({ change, steps = 3, level = NaN, zone: name }: Input) {
  return advised(() =>
    inRoom(async (roon, zone) => {
      if (change === "set") return setVolume(roon, zone, String(level));
      if (change === "mute" || change === "unmute") return mute(roon, zone, change === "mute");
      const count = Math.max(1, Math.min(Math.round(steps), 5));
      let message = "";
      // One by one, because outputs with only plus and minus take no other size.
      for (let step = 0; step < count; step++) message = await stepVolume(roon, zone, change === "up" ? 1 : -1);
      return `${message} by ${count === 1 ? "1 step" : `${count} steps`}`;
    }, name),
  );
}

// A wrong level can be far too loud. The rest is small, or undone in a moment.
export const confirmation: Tool.Confirmation<Input> = async ({ change, level = NaN, zone: name }) =>
  change === "set"
    ? advised(async () => {
        const zone = await knownZone(name);
        const outputs = adjustable(zone);
        // Here too, because a card for a level that Roon refuses would be of no use.
        for (const output of outputs) checkVolume(output, String(level));
        const wanted = outputs[0].volume?.type === "db" ? `${level} dB` : String(level);
        const levels = outputs.map((output) => `${output.display_name} ${volumeLabel(output)}`);
        return {
          message: `Set **${zone.display_name}** volume to **${wanted}**?`,
          info: [
            { name: "Zone", value: zone.display_name },
            { name: "Current", value: levels.length > 1 ? inList(levels) : volumeLabel(outputs[0]) },
            { name: "New", value: wanted },
          ],
        };
      })
    : undefined;
