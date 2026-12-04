export function initializeDisclosure(button, panel, { expandedLabel, collapsedLabel }) {
  const setExpanded = (expanded) => {
    panel.hidden = !expanded;
    button.setAttribute('aria-expanded', String(expanded));
    button.textContent = expanded ? expandedLabel : collapsedLabel;
  };
  setExpanded(false);
  button.addEventListener('click', () => {
    setExpanded(button.getAttribute('aria-expanded') !== 'true');
  });
  return setExpanded;
}

export function collectGroupValues(groups, prefix, readValue) {
  return Object.fromEntries(groups.map(({ key, label }) => [
    key,
    readValue(`${prefix}-${key}`, label)
  ]));
}
