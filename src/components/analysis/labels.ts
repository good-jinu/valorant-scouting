// English display labels for the analysis data.

export const WIN_TYPE_LABEL: Record<string, string> = {
  opponentEliminated: 'Opponents eliminated',
  bombExploded: 'Spike exploded',
  bombDefused: 'Spike defused',
  timeExpired: 'Time expired',
}

export const SIDE_LABEL: Record<string, string> = { attacker: 'Attack', defender: 'Defense' }

export const BUY_LABEL: Record<string, string> = {
  Pistol: 'Pistol',
  Eco: 'Eco',
  Half: 'Half',
  Force: 'Force',
  Full: 'Full',
  OT: 'Overtime',
}

export const WEAPON_LABEL: Record<string, string> = {
  vandal: 'Vandal',
  phantom: 'Phantom',
  operator: 'Operator',
  guardian: 'Guardian',
  bulldog: 'Bulldog',
  stinger: 'Stinger',
  outlaw: 'Outlaw',
  classic: 'Classic',
  ghost: 'Ghost',
  sheriff: 'Sheriff',
  spectre: 'Spectre',
  marshal: 'Marshal',
  none: 'None',
  other: 'Other',
}

export const MAP_KO: Record<string, string> = {
  abyss: 'Abyss',
  ascent: 'Ascent',
  bind: 'Bind',
  breeze: 'Breeze',
  corrode: 'Corrode',
  fracture: 'Fracture',
  haven: 'Haven',
  icebox: 'Icebox',
  lotus: 'Lotus',
  pearl: 'Pearl',
  split: 'Split',
  summit: 'Summit',
  sunset: 'Sunset',
}

export const mapName = (m: string) => MAP_KO[m] ?? m.charAt(0).toUpperCase() + m.slice(1)

export const LAYER_COLORS = {
  killCloud9: [63, 200, 120] as [number, number, number],
  killOther: [170, 110, 230] as [number, number, number],
  death: [170, 170, 170] as [number, number, number],
  plantCloud9: [250, 180, 40] as [number, number, number],
  plantOther: [240, 110, 70] as [number, number, number],
  skillCloud9: [63, 162, 245] as [number, number, number],
  skillOther: [240, 80, 80] as [number, number, number],
}
