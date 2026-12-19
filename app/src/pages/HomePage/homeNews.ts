import heroImage from "../../assets/img/empty-roster-banner.webp";
import { latestPatchNote } from "../PatchNotesPage/patchNotes";

type NewsItem = {
  title: string;
  description: string;
  action: string;
  href: string;
  comingSoon?: boolean;
  image?: string;
  tone?: "emerald";
};

export const homeNews: NewsItem[] = [
  {
    title: latestPatchNote.title,
    description: `Read the Patch Notes ${latestPatchNote.version.toUpperCase()}`,
    action: "View changes",
    href: "/patch-notes",
    image: latestPatchNote.image
  },
  {
    title: "Arcane Legends Origins",
    description:
      "Read how the Arcane Ledger Project started, its technical challenges and its future",
    action: "Read the story",
    comingSoon: true,
    href: "https://yuriypyrih.dev/blogs/6jMgzCzjSZetAYyXnbM0tx",
    image: heroImage
  },
  {
    title: "Community Survey",
    description: "Help improve Arcane Ledger",
    action: "Take the survey",
    comingSoon: true,
    href: "https://docs.google.com/forms/d/e/1FAIpQLSe4uzmhHgY6K9evZsO-kMC_KgfWq5jh1NGQnBwJJ-bDisPI4Q/viewform",
    tone: "emerald"
  }
];
