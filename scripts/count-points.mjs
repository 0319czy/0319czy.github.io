import { generatePointCloud } from '../src/pointCloud.js';

const data = generatePointCloud();
const breakdown = Object.entries(data.counts)
  .map(([name, value]) => `${name}=${value.toLocaleString('en-US')}`)
  .join(' ');
console.log(`[point-count] total=${data.count.toLocaleString('en-US')} ${breakdown}`);
