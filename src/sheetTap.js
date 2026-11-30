/**
 * iPhone WebKit delivers the click for a sheet tap after the keyboard has
 * already moved the sheet. The click then hits the dimmed backdrop and was
 * closing the sheet. A tap that started inside the sheet must not dismiss it.
 */
export function isGhostSheetDismiss(touchInsideSheet, clickInsideSheet) {
  return Boolean(touchInsideSheet) && !clickInsideSheet;
}
