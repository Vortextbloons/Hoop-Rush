import type { Snippet } from 'svelte';

export type ButtonTone = 'default' | 'primary' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'md' | 'sm';
export type BadgeTone = 'neutral' | 'primary' | 'accent' | 'positive' | 'negative';

export interface ComparisonRow {
  label: string;
  left: string | number;
  right: string | number;
  note?: string | null;
  highlight?: 'left' | 'right' | null;
  bold?: boolean;
}

export interface BoxScoreTeam {
  name: string;
  score?: string | number;
  periods?: readonly (string | number)[];
  isUser?: boolean;
  logo?: Snippet;
}

export interface SeriesRecapGame {
  gameNumber: number;
  won: boolean;
  score: string;
  overtime?: boolean;
  standout?: string | null;
  note?: string | null;
}
