/**
 * The device's kiosk (deploy/pi/kiosk.sh opens http://127.0.0.1:8000/?kiosk): no mouse
 * pointer at all on BMO's screen. labwc turns touches into pointer events and a USB mouse may
 * be plugged in for maintenance, so "(hover: hover)" cannot tell the device apart; the address
 * can. Production builds only: in development `?kiosk` just hides the dashboard.
 */
export function hidesCursor(search: string, production: boolean): boolean {
  return production && new URLSearchParams(search).has('kiosk');
}
