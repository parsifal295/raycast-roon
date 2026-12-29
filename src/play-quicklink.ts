import { type LaunchProps, showHUD, showToast, Toast } from "@raycast/api";
import { type Kind, type Link, play, readLink } from "./music";
import { inZone, open, refreshMenuBar, showFailure } from "./run";
import { Refusal, shorten } from "./view";

// Where a Quicklink can be made. Search Roon has none for playlists, because they may not be the user's own.
const LISTS: Partial<Record<Kind, { title: string; command: string }>> = {
  album: { title: "Search Roon", command: "search" },
  playlist: { title: "Play Playlist", command: "playlists" },
  station: { title: "Play Live Radio", command: "live-radio" },
};

// Without a window Raycast shows this as a HUD, which cuts off a line after about 60 characters.
async function refuse(title: string, message: string, kind?: Kind) {
  const list = kind && LISTS[kind];
  const primaryAction = list && { title: list.title, onAction: () => open(list.command) };
  await showToast({ style: Toast.Style.Failure, title, message, primaryAction });
}

export default async ({ launchContext }: LaunchProps<{ launchContext?: Partial<Link> }>) => {
  const link = readLink(launchContext);
  if (!link) {
    return Object.keys(launchContext ?? {}).length
      ? refuse("This Quicklink cannot be read", "Nothing was played. Create it again.", "album")
      : refuse(
          "No music selected",
          "Open Search Roon or Browse Library, press ⌘K on an item, and choose Create Quicklink.",
          "album",
        );
  }
  const { kind, zone: wanted } = link;
  const title = shorten(link.title);
  // Roon takes seconds for a search.
  const toast = await showToast({
    style: Toast.Style.Animated,
    title: `Finding ${title.replace(/…?$/, "…")}`,
    message: wanted?.name ?? "Current zone",
  });
  try {
    const message = await inZone(
      async (roon, zone) => `${await play(roon, zone, link)} in ${zone.display_name}`,
      wanted,
    );
    await toast.hide();
    await showHUD(message);
    await refreshMenuBar();
  } catch (error) {
    if (!(error instanceof Refusal)) return showFailure(error);
    const again = "Nothing was played. Create the Quicklink again.";
    if (error.reason === "zone") {
      const how = "Nothing was played. Turn it on in Roon, or create the Quicklink again.";
      await refuse(`${wanted?.name} is not available`, how);
    } else if (error.reason === "missing") {
      await refuse(`"${title}" was not found`, again, kind);
    } else if (kind === "album") {
      // A new link has the cover that the album has now.
      await refuse(`Several albums match "${title}"`, again, kind);
    } else {
      await refuse(`Several ${kind}s match "${title}"`, "Nothing was played. Give them different names in Roon.");
    }
  }
};
