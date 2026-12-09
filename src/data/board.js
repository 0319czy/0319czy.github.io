/**
 * Plain board layout data. Coordinates are board-plane millimetres:
 * x grows to the right, y grows toward the top, and z is height above FR4.
 * Rendering code derives every point from this file; tweak placement here.
 *
 * The component ids are a public contract with the site's content layer.
 */
export const board = {
  width: 160,
  height: 100,
  thickness: 0.8,
  center: [0, 0],
  surface: 0.06,
  mountingHoles: [
    [-70, -40],
    [70, -40],
    [-70, 40],
    [70, 40],
  ],
  components: [
    {
      id: 'mcu',
      type: 'lqfp',
      position: [0, 2],
      size: [18, 18],
      height: 1.8,
      label: 'STM32F407 · LQFP-100',
    },
    {
      id: 'power',
      type: 'buck-boost',
      position: [-46, 2],
      size: [32, 36],
      height: 5.2,
      label: 'BUCK-BOOST',
    },
    {
      id: 'capbank',
      type: 'capacitor-bank',
      position: [-70, 4],
      size: [12, 30],
      height: 4.4,
      label: 'CAP BANK',
    },
    {
      id: 'jetson',
      type: 'pin-header',
      position: [52, 8],
      size: [11, 46],
      height: 3.8,
      rows: 2,
      pins: 40,
      label: 'JETSON 2×20',
    },
    {
      id: 'can',
      type: 'can-interface',
      position: [-42, -31],
      size: [32, 14],
      height: 2.6,
      label: 'CAN · XCVR',
    },
    {
      id: 'usb',
      type: 'usb-c',
      position: [0, -45],
      size: [18, 8],
      height: 3.0,
      label: 'USB-C',
    },
    {
      id: 'swd',
      type: 'debug-header',
      position: [53, -33],
      size: [14, 12],
      height: 2.8,
      rows: 2,
      pins: 10,
      label: 'SWD 2×5',
    },
    {
      id: 'imu',
      type: 'qfn',
      position: [23, 18],
      size: [8, 8],
      height: 1.1,
      label: 'IMU · QFN',
    },
    {
      id: 'xtal',
      type: 'crystal',
      position: [17, -9],
      size: [8, 4],
      height: 1.1,
      label: 'XTAL',
    },
    {
      id: 'leds',
      type: 'led-row',
      position: [30, 43],
      size: [20, 5],
      height: 1.6,
      label: 'STATUS LEDs',
    },
  ],
  /**
   * 45°/90° PCB routes. The first point sits at the MCU end so the shader can
   * march light outward using cumulative distance from that first sample.
   */
  traces: [
    {
      id: 'mcu-power',
      from: 'mcu',
      to: 'power',
      points: [[-9, 2], [-18, 2], [-22, 6], [-33, 6], [-36, 2]],
    },
    {
      id: 'mcu-capbank',
      from: 'mcu',
      to: 'capbank',
      points: [[-9, 5], [-20, 5], [-24, 9], [-24, 26], [-62, 26], [-66, 22], [-66, 7], [-69, 4]],
    },
    {
      id: 'mcu-jetson',
      from: 'mcu',
      to: 'jetson',
      points: [[9, 2], [22, 2], [25, 5], [49, 5], [52, 8]],
    },
    {
      id: 'mcu-can',
      from: 'mcu',
      to: 'can',
      points: [[-7, -9], [-13, -15], [-13, -24], [-24, -24], [-29, -29], [-43, -29], [-45, -31]],
    },
    {
      id: 'mcu-usb',
      from: 'mcu',
      to: 'usb',
      points: [[0, -11], [0, -30], [0, -41]],
    },
    {
      id: 'mcu-swd',
      from: 'mcu',
      to: 'swd',
      points: [[9, -3], [20, -3], [23, 0], [23, -28], [28, -33], [46, -33]],
    },
    {
      id: 'mcu-imu',
      from: 'mcu',
      to: 'imu',
      points: [[9, 10], [14, 10], [17, 13], [19, 15], [19, 18]],
    },
    {
      id: 'mcu-xtal',
      from: 'mcu',
      to: 'xtal',
      points: [[8, -7], [12, -7], [14, -9], [16, -9]],
    },
    {
      id: 'mcu-leds',
      from: 'mcu',
      to: 'leds',
      points: [[7, 11], [16, 11], [20, 15], [20, 32], [24, 36], [30, 36], [30, 40]],
    },
    {
      id: 'power-capbank',
      from: 'power',
      to: 'capbank',
      points: [[-60, 4], [-63, 7], [-66, 7], [-69, 4]],
    },
  ],
};

export const componentIndex = Object.fromEntries(
  board.components.map((component, index) => [component.id, index]),
);
