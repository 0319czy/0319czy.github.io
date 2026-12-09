import * as THREE from 'three';
import { board, componentIndex } from './data/board.js';
import { getContent, sections } from './content.js';

/**
 * DOM layer for Phase 2. Everything persistent is created once:
 *   * one detail panel per component (shown/hidden, never rebuilt on hover)
 *   * one edge-guide button per component (created once, transformed per frame)
 *   * a hidden keyboard navigation list and the resume overlay.
 * Per-frame code only projects, clamps and writes transforms when values move.
 */

const _project = new THREE.Vector3();
const CORNERS = [
  [-1, -1],
  [1, -1],
  [-1, 1],
  [1, 1],
];

const candidateLeft = new Float64Array(4);
const candidateTop = new Float64Array(4);
const candidateScore = new Float64Array(4);
const _bounds = { minX: 0, minY: 0, maxX: 0, maxY: 0 };
const SIDES = ['left', 'right', 'top', 'bottom'];

function clamp(value, min, max) {
  return value < min ? min : value > max ? max : value;
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function linkLabel(url) {
  try {
    const parsed = new URL(url);
    const path = parsed.pathname === '/' ? '' : parsed.pathname;
    return `${parsed.hostname.replace(/^www\./, '')}${path}`;
  } catch {
    return url;
  }
}

function buildPanel(index, component, data) {
  const panel = el('article', 'detail-panel');
  panel.dataset.id = component.id;
  panel.setAttribute('aria-hidden', 'true');
  panel.setAttribute('aria-label', `${data.title} 详情`);

  const close = el('button', 'panel-close', '×');
  close.type = 'button';
  close.setAttribute('aria-label', '关闭详情');

  const kicker = el('div', 'panel-kicker');
  kicker.append(el('span', 'panel-label', component.label));
  kicker.append(el('span', 'panel-index', String(index + 1).padStart(2, '0')));

  const heading = el('h2', 'panel-title', data.title);
  const subtitle = el('p', 'panel-subtitle', data.subtitle);

  panel.append(close, kicker, heading, subtitle);

  if (data.bullets && data.bullets.length) {
    const list = el('ul', 'panel-bullets');
    for (const bullet of data.bullets) list.append(el('li', null, bullet));
    panel.append(list);
  }

  if (data.tags && data.tags.length) {
    const tags = el('ul', 'panel-tags');
    for (const tag of data.tags) tags.append(el('li', null, tag));
    panel.append(tags);
  }

  if (data.links && data.links.length) {
    const links = el('div', 'panel-links');
    for (const url of data.links) {
      const anchor = el('a', 'panel-link');
      anchor.href = url;
      anchor.target = '_blank';
      anchor.rel = 'noopener noreferrer';
      anchor.append(el('span', 'panel-link-text', linkLabel(url)));
      anchor.append(el('span', 'panel-link-arrow', '↗'));
      links.append(anchor);
    }
    panel.append(links);
  }

  return panel;
}

function buildResume() {
  const view = el('div', 'resume-view');
  view.hidden = true;
  view.setAttribute('aria-label', '纯文本简历');
  view.setAttribute('role', 'dialog');
  view.setAttribute('aria-modal', 'true');

  const inner = el('div', 'resume-inner');
  const top = el('header', 'resume-top');
  const heading = el('div', 'resume-heading');
  heading.append(el('p', 'resume-kicker', 'CURRICULUM VITAE · 简历模式'));
  heading.append(el('h1', 'resume-name', '陈子煜'));
  heading.append(el('p', 'resume-role', '嵌入式硬件 / 电源 / PCB / 控制固件'));
  const back = el('button', 'resume-back', '← 返回板卡');
  back.type = 'button';
  top.append(heading, back);
  inner.append(top);

  for (let i = 0; i < sections.length; i += 1) {
    const section = sections[i];
    const block = el('section', 'resume-section');
    const sectionHead = el('div', 'resume-section-head');
    sectionHead.append(el('span', 'resume-section-index', String(i + 1).padStart(2, '0')));
    sectionHead.append(el('h2', 'resume-section-title', section.title));
    block.append(sectionHead);
    if (section.subtitle) block.append(el('p', 'resume-subtitle', section.subtitle));

    if (section.bullets && section.bullets.length) {
      const list = el('ul', 'resume-list');
      for (const bullet of section.bullets) list.append(el('li', null, bullet));
      block.append(list);
    }

    if (section.tags && section.tags.length) {
      const tags = el('ul', 'resume-tags');
      for (const tag of section.tags) tags.append(el('li', null, tag));
      block.append(tags);
    }

    if (section.links && section.links.length) {
      const links = el('div', 'resume-links');
      for (const url of section.links) {
        const anchor = el('a', 'resume-link');
        anchor.href = url;
        anchor.target = '_blank';
        anchor.rel = 'noopener noreferrer';
        anchor.textContent = linkLabel(url);
        links.append(anchor);
      }
      block.append(links);
    }
    inner.append(block);
  }

  const footer = el('footer', 'resume-footer', '陈子煜 · 2027 届 · 2153420184@qq.com');
  inner.append(footer);
  view.append(inner);
  return { view, back };
}

export function createOverlay({ onGuideActivate, onKeyboardActivate, onPanelClose, onResumeChange }) {
  const body = document.body;

  // --- Detail panels ---------------------------------------------------------
  const panels = board.components.map((component, index) =>
    buildPanel(index, component, getContent(component.id)),
  );
  for (const panel of panels) body.append(panel);

  const panelSizes = new Map();
  let openIndex = -1;
  let panelHovered = false;
  let panelX = Number.NaN;
  let panelY = Number.NaN;

  for (let i = 0; i < panels.length; i += 1) {
    const panel = panels[i];
    panel.addEventListener('pointerenter', () => {
      panelHovered = true;
    });
    panel.addEventListener('pointerleave', () => {
      panelHovered = false;
    });
    const close = panel.querySelector('.panel-close');
    close.addEventListener('click', () => {
      hidePanel();
      if (onPanelClose) onPanelClose(i);
    });
  }

  function showPanel(index, camera, width, height) {
    if (openIndex === index) {
      if (camera) positionPanel(camera, width, height, index);
      return;
    }
    if (openIndex >= 0) {
      panels[openIndex].classList.remove('is-open');
      panels[openIndex].setAttribute('aria-hidden', 'true');
    }
    const panel = panels[index];
    openIndex = index;
    panelHovered = false;
    panelX = Number.NaN;
    panelY = Number.NaN;
    panelSizes.set(index, { width: panel.offsetWidth, height: panel.offsetHeight });
    // Position first, then start the fade-in: no one-frame flash at (0, 0).
    if (camera) positionPanel(camera, width, height, index);
    panel.classList.add('is-open');
    panel.setAttribute('aria-hidden', 'false');
  }

  function hidePanel() {
    if (openIndex < 0) return;
    const panel = panels[openIndex];
    panel.classList.remove('is-open');
    panel.setAttribute('aria-hidden', 'true');
    panelHovered = false;
    openIndex = -1;
  }

  function projectBounds(camera, component, width, height) {
    const [cx, cy] = component.position;
    const [sx, sy] = component.size;
    const z = board.surface + component.height;
    _bounds.minX = Infinity;
    _bounds.minY = Infinity;
    _bounds.maxX = -Infinity;
    _bounds.maxY = -Infinity;
    for (let i = 0; i < 4; i += 1) {
      _project.set(cx + CORNERS[i][0] * sx * 0.5, cy + CORNERS[i][1] * sy * 0.5, z);
      _project.project(camera);
      const px = (_project.x * 0.5 + 0.5) * width;
      const py = (-_project.y * 0.5 + 0.5) * height;
      if (px < _bounds.minX) _bounds.minX = px;
      if (px > _bounds.maxX) _bounds.maxX = px;
      if (py < _bounds.minY) _bounds.minY = py;
      if (py > _bounds.maxY) _bounds.maxY = py;
    }
    return _bounds;
  }

  function positionPanel(camera, width, height, index) {
    const component = board.components[index];
    const size = panelSizes.get(index) || { width: 320, height: 280 };
    const panelWidth = Math.min(size.width, width - 24);
    const panelHeight = size.height;
    const margin = width < 640 ? 12 : 18;
    const gap = width < 640 ? 14 : 18;
    const bounds = projectBounds(camera, component, width, height);
    const centerX = (bounds.minX + bounds.maxX) / 2;
    const centerY = (bounds.minY + bounds.maxY) / 2;
    const maxLeft = Math.max(margin, width - margin - panelWidth);
    const maxTop = Math.max(margin, height - margin - panelHeight);

    // Four candidate placements: right, left, below, above. Pick the first one
    // that fits inside the viewport and clears the component footprint; if none
    // fits, choose the one with the least overlap (then clamp).
    candidateLeft[0] = bounds.maxX + gap;
    candidateTop[0] = clamp(centerY - panelHeight / 2, margin, maxTop);
    candidateLeft[1] = bounds.minX - gap - panelWidth;
    candidateTop[1] = clamp(centerY - panelHeight / 2, margin, maxTop);
    candidateLeft[2] = clamp(centerX - panelWidth / 2, margin, maxLeft);
    candidateTop[2] = bounds.maxY + gap;
    candidateLeft[3] = clamp(centerX - panelWidth / 2, margin, maxLeft);
    candidateTop[3] = bounds.minY - gap - panelHeight;

    let best = -1;
    for (let i = 0; i < 4; i += 1) {
      const left = clamp(candidateLeft[i], margin, maxLeft);
      const top = clamp(candidateTop[i], margin, maxTop);
      const inside =
        left >= margin - 0.5 &&
        top >= margin - 0.5 &&
        left + panelWidth <= width - margin + 0.5 &&
        top + panelHeight <= height - margin + 0.5;
      const overlapX = Math.min(left + panelWidth, bounds.maxX) - Math.max(left, bounds.minX);
      const overlapY = Math.min(top + panelHeight, bounds.maxY) - Math.max(top, bounds.minY);
      const overlap = overlapX > 0 && overlapY > 0 ? overlapX * overlapY : 0;
      candidateLeft[i] = left;
      candidateTop[i] = top;
      candidateScore[i] = (inside ? 0 : 1e9) + overlap;
      if (best < 0 || candidateScore[i] < candidateScore[best]) best = i;
    }

    const left = Math.round(candidateLeft[best]);
    const top = Math.round(candidateTop[best]);
    if (left !== panelX || top !== panelY) {
      panelX = left;
      panelY = top;
      panels[index].style.transform = `translate3d(${left}px, ${top}px, 0)`;
    }
  }

  function updatePanel(camera, width, height) {
    if (openIndex < 0) return;
    positionPanel(camera, width, height, openIndex);
  }

  // --- Edge guides -----------------------------------------------------------
  const guideLayer = el('div', 'edge-guides');
  guideLayer.setAttribute('aria-label', '屏幕外的组件');
  body.append(guideLayer);

  const guides = board.components.map((component, index) => {
    const data = getContent(component.id);
    const button = el('button', 'edge-guide');
    button.type = 'button';
    button.dataset.id = component.id;
    button.tabIndex = -1;
    button.setAttribute('aria-hidden', 'true');
    button.setAttribute('aria-label', `飞向 ${data.title}`);
    const arrow = el('span', 'guide-arrow');
    const label = el('span', 'guide-title', data.title);
    button.append(arrow, label);
    button.addEventListener('click', () => {
      if (onGuideActivate) onGuideActivate(component.id, index);
    });
    button.addEventListener('pointerenter', () => {
      guideHovered = true;
    });
    button.addEventListener('pointerleave', () => {
      guideHovered = false;
    });
    guideLayer.append(button);
    const width = button.offsetWidth || 92;
    const height = button.offsetHeight || 24;
    return {
      button,
      arrow,
      visible: false,
      x: -1e9,
      y: -1e9,
      angle: -1e9,
      width,
      height,
      side: 'left',
      ideal: 0,
      place: 0,
    };
  });

  let guideHovered = false;

  const sideGroups = { left: [], right: [], top: [], bottom: [] };
  const compareIdeal = (a, b) => guides[a].ideal - guides[b].ideal;

  function updateGuides(camera, width, height, enabled) {
    const inset = 26;
    const marginX = Math.min(64, Math.max(42, width * 0.13));
    const marginY = 38;
    sideGroups.left.length = 0;
    sideGroups.right.length = 0;
    sideGroups.top.length = 0;
    sideGroups.bottom.length = 0;

    for (let i = 0; i < guides.length; i += 1) {
      const component = board.components[i];
      const guide = guides[i];
      _project.set(component.position[0], component.position[1], board.surface + component.height * 0.7);
      _project.project(camera);
      const px = (_project.x * 0.5 + 0.5) * width;
      const py = (-_project.y * 0.5 + 0.5) * height;
      const onScreen =
        _project.z < 1 && px >= inset && px <= width - inset && py >= inset && py <= height - inset;
      const visible = Boolean(enabled) && _project.z < 1 && !onScreen;
      if (visible !== guide.visible) {
        guide.visible = visible;
        guide.button.classList.toggle('is-visible', visible);
        guide.button.setAttribute('aria-hidden', visible ? 'false' : 'true');
        guide.button.tabIndex = visible ? 0 : -1;
      }
      if (!visible) continue;

      // Pick the edge with the largest overshoot, then park the guide on that
      // edge and let the packing pass below separate overlapping labels.
      const leftOver = marginX - px;
      const rightOver = px - (width - marginX);
      const topOver = marginY - py;
      const bottomOver = py - (height - marginY);
      let side = 'left';
      let overshoot = leftOver;
      if (rightOver > overshoot) {
        side = 'right';
        overshoot = rightOver;
      }
      if (topOver > overshoot) {
        side = 'top';
        overshoot = topOver;
      }
      if (bottomOver > overshoot) {
        side = 'bottom';
        overshoot = bottomOver;
      }
      guide.side = side;
      guide.ideal = side === 'left' || side === 'right' ? py : px;
      sideGroups[side].push(i);
    }

    for (let s = 0; s < SIDES.length; s += 1) {
      const side = SIDES[s];
      const group = sideGroups[side];
      if (group.length === 0) continue;
      group.sort(compareIdeal);
      const vertical = side === 'left' || side === 'right';
      const min = vertical ? marginY : marginX;
      const max = vertical ? height - marginY : width - marginX;
      const gap = 7;

      let cursor = min;
      for (let k = 0; k < group.length; k += 1) {
        const guide = guides[group[k]];
        const half = (vertical ? guide.height : guide.width) / 2;
        let place = clamp(guide.ideal, min, max);
        place = Math.max(place, cursor + half);
        guide.place = place;
        cursor = place + half + gap;
      }
      let limit = max;
      for (let k = group.length - 1; k >= 0; k -= 1) {
        const guide = guides[group[k]];
        const half = (vertical ? guide.height : guide.width) / 2;
        const place = Math.min(guide.place, limit - half);
        guide.place = place;
        limit = place - half - gap;
      }
    }

    for (let i = 0; i < guides.length; i += 1) {
      const guide = guides[i];
      if (!guide.visible) continue;
      const px = guide.side === 'left' ? marginX : guide.side === 'right' ? width - marginX : guide.place;
      const py = guide.side === 'top' ? marginY : guide.side === 'bottom' ? height - marginY : guide.place;
      if (Math.abs(px - guide.x) > 0.4 || Math.abs(py - guide.y) > 0.4) {
        guide.x = px;
        guide.y = py;
        guide.button.style.transform = `translate3d(${Math.round(px)}px, ${Math.round(py)}px, 0) translate(-50%, -50%)`;
      }
      // Arrow from the guide toward the off-screen component.
      _project.set(
        board.components[i].position[0],
        board.components[i].position[1],
        board.surface + board.components[i].height * 0.7,
      );
      _project.project(camera);
      const tx = (_project.x * 0.5 + 0.5) * width;
      const ty = (-_project.y * 0.5 + 0.5) * height;
      const angle = Math.atan2(ty - py, tx - px);
      if (Math.abs(angle - guide.angle) > 0.02) {
        guide.angle = angle;
        guide.arrow.style.transform = `rotate(${angle.toFixed(3)}rad)`;
      }
    }
  }

  // --- Keyboard navigation ---------------------------------------------------
  const keyboardNav = el('nav', 'kbd-nav');
  keyboardNav.setAttribute('aria-label', '组件键盘导航');
  keyboardNav.append(el('p', 'kbd-hint', 'Tab 选择组件 · Enter 打开 · Esc 关闭'));
  const keyboardList = el('div', 'kbd-list');
  board.components.forEach((component, index) => {
    const data = getContent(component.id);
    const button = el('button', 'kbd-item', data.title);
    button.type = 'button';
    button.dataset.id = component.id;
    button.addEventListener('click', () => {
      if (onKeyboardActivate) onKeyboardActivate(component.id, index);
    });
    keyboardList.append(button);
  });
  keyboardNav.append(keyboardList);
  body.append(keyboardNav);

  // --- Resume ----------------------------------------------------------------
  const resume = buildResume();
  body.append(resume.view);
  let resumeOpen = false;

  const resumeToggle = el('button', 'resume-toggle', '简历模式');
  resumeToggle.type = 'button';
  resumeToggle.setAttribute('aria-pressed', 'false');
  body.append(resumeToggle);

  function setResumeOpen(open, { focus = true } = {}) {
    if (resumeOpen === open) return;
    resumeOpen = open;
    resume.view.hidden = !open;
    document.body.classList.toggle('resume-open', open);
    resumeToggle.textContent = open ? '返回板卡' : '简历模式';
    resumeToggle.setAttribute('aria-pressed', String(open));
    if (open) {
      resume.view.scrollTop = 0;
      if (focus) resume.back.focus({ preventScroll: true });
    } else if (focus) {
      resumeToggle.focus({ preventScroll: true });
    }
    if (onResumeChange) onResumeChange(open);
  }

  resumeToggle.addEventListener('click', () => setResumeOpen(!resumeOpen));
  resume.back.addEventListener('click', () => setResumeOpen(false));

  function resize() {
    if (openIndex >= 0) {
      const panel = panels[openIndex];
      panelSizes.set(openIndex, { width: panel.offsetWidth, height: panel.offsetHeight });
      panelX = Number.NaN;
      panelY = Number.NaN;
    }
  }

  return {
    showPanel,
    hidePanel,
    isPanelOpen: () => openIndex >= 0,
    openPanelIndex: () => openIndex,
    isPanelHovered: () => panelHovered,
    isGuideHovered: () => guideHovered,
    updatePanel,
    updateGuides,
    resize,
    isResumeOpen: () => resumeOpen,
    setResumeOpen,
    isResumeView: () => resumeOpen,
    toggleResume: () => setResumeOpen(!resumeOpen),
    componentIndex,
  };
}
