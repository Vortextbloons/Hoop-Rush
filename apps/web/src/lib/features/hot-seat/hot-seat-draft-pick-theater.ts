export const SPARKS = [
  { sx: '-88px', sy: '-74px', rot: '-52deg', delay: '0ms', dur: '1100ms', tone: 'gold' },
  { sx: '82px', sy: '-92px', rot: '40deg', delay: '50ms', dur: '1020ms', tone: 'white' },
  { sx: '-52px', sy: '-124px', rot: '-18deg', delay: '95ms', dur: '1180ms', tone: 'team' },
  { sx: '124px', sy: '-48px', rot: '76deg', delay: '30ms', dur: '960ms', tone: 'gold' },
  { sx: '-132px', sy: '-28px', rot: '-82deg', delay: '85ms', dur: '1080ms', tone: 'white' },
  { sx: '58px', sy: '-138px', rot: '20deg', delay: '125ms', dur: '1240ms', tone: 'gold' },
  { sx: '-26px', sy: '-86px', rot: '48deg', delay: '150ms', dur: '980ms', tone: 'white' },
  { sx: '108px', sy: '-108px', rot: '-32deg', delay: '65ms', dur: '1120ms', tone: 'team' },
  { sx: '-78px', sy: '-102px', rot: '62deg', delay: '180ms', dur: '1040ms', tone: 'gold' },
  { sx: '14px', sy: '-150px', rot: '-10deg', delay: '110ms', dur: '1280ms', tone: 'white' },
  { sx: '144px', sy: '-22px', rot: '88deg', delay: '170ms', dur: '1000ms', tone: 'gold' },
  { sx: '-146px', sy: '-68px', rot: '-44deg', delay: '195ms', dur: '1100ms', tone: 'team' },
  { sx: '72px', sy: '-64px', rot: '28deg', delay: '210ms', dur: '960ms', tone: 'white' },
  { sx: '-100px', sy: '-120px', rot: '74deg', delay: '235ms', dur: '1200ms', tone: 'gold' },
] as const;

export function ordinal(value: number): string {
  const mod100 = value % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${value}th`;
  const mod10 = value % 10;
  if (mod10 === 1) return `${value}st`;
  if (mod10 === 2) return `${value}nd`;
  if (mod10 === 3) return `${value}rd`;
  return `${value}th`;
}

export function pickTierLabel(pickNumber: number): string {
  if (pickNumber === 1) return 'No. 1 overall';
  if (pickNumber <= 4) return 'Top-four pick';
  if (pickNumber <= 14) return 'Lottery pick';
  return 'First-round pick';
}
