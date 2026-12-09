/**
 * Single source of truth for the board-cloud palette. Swap these values to
 * re-skin the whole scene; the shader receives them as uniforms and does not
 * hard-code colours.
 */
export const palette = {
  background: 0x0a0806,
  board: 0xa86434,
  boardAlt: 0x6e3c1b,
  trace: 0xd4621a,
  traceHot: 0xffb066,
  component: 0xffe3bd,
  pin: 0xfff4df,
  via: 0x63c9c4,
  radar: 0x54dce8,
};

export const kind = {
  board: 0,
  trace: 1,
  component: 2,
  pin: 3,
  via: 4,
};
