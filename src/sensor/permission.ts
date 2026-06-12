/**
 * iOS 13+ 的 DeviceMotion / DeviceOrientation 需要在 user gesture 內
 * 同步呼叫 requestPermission()。Android / 桌機沒有這個 API，直接視為可用。
 */

export type SensorPermission = 'granted' | 'denied' | 'not-required';

interface PermissionRequestable {
  requestPermission?: () => Promise<'granted' | 'denied'>;
}

export function needsPermission(): boolean {
  const dme = DeviceMotionEvent as unknown as PermissionRequestable;
  return typeof dme.requestPermission === 'function';
}

/**
 * 必須直接在 click handler 內呼叫（不能先 await 別的東西），
 * 否則 iOS 會視為非 user gesture 而直接 deny。
 */
export function requestSensorPermission(): Promise<SensorPermission> {
  const dme = DeviceMotionEvent as unknown as PermissionRequestable;
  const doe = DeviceOrientationEvent as unknown as PermissionRequestable;

  if (typeof dme.requestPermission !== 'function') {
    return Promise.resolve('not-required');
  }

  // 兩個 requestPermission 都要在同一個 gesture tick 內同步發出
  const motionP = dme.requestPermission();
  const orientP =
    typeof doe.requestPermission === 'function'
      ? doe.requestPermission()
      : Promise.resolve('granted' as const);

  return Promise.all([motionP, orientP]).then(([m, o]) =>
    m === 'granted' && o === 'granted' ? 'granted' : 'denied',
  );
}
