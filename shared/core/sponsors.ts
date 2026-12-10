/** Shared sponsor roster rendered on tool pages and /sponsors/ (Part A4). */
export type Sponsor = {
  name: string;
  url: string;
  tagline?: string;
  logo?: string;
  width?: number;
  height?: number;
};

export const SPONSORS: Sponsor[] = [
  { name: "Tool Enhancer", url: "https://toolenhancer.com/", tagline: "Enhance your everyday tools" },
];

export const SPONSOR_SLOTS = 5;
