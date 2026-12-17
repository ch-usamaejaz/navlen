// On/off and delete for the rows of a settings table (searches, boards, rules).
import { del, patch } from '../../api.js';
import { useUiStore } from '../../stores/ui.js';

export function rowActions(basePath, rows) {
  const ui = useUiStore();

  async function toggle(row, checkbox) {
    const enabled = checkbox.checked;
    try {
      await patch(`${basePath}/${row.id}`, { enabled });
      row.enabled = enabled;
    } catch (e) {
      checkbox.checked = !enabled;
      ui.showToast(e.message);
    }
  }

  async function remove(row) {
    await del(`${basePath}/${row.id}`);
    const i = rows.value.indexOf(row);
    if (i >= 0) rows.value.splice(i, 1);
  }

  return { toggle, remove };
}
