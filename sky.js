'use strict';

window.SkyMath = (() => {
  const rad = Math.PI / 180;
  const day = 86_400_000;
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const wrap = degrees => ((degrees % 360) + 360) % 360;

  function polar(ra, dec, pole) {
    const radius = (90 - pole * dec) / 90;
    const angle = ra * rad;
    return [-pole * radius * Math.sin(angle), -radius * Math.cos(angle), radius];
  }

  // USNO sidereal-time and horizon formulas, with IAU 1976 precession from J2000.
  function observerFrame(latitude, longitude, instant) {
    const days = instant.getTime() / day + 2440587.5 - 2451545;
    const t = days / 36525;
    const t2 = t * t;
    const t3 = t2 * t;
    const zeta = (2306.2181 * t + .30188 * t2 + .017998 * t3) * rad / 3600;
    const z = (2306.2181 * t + 1.09468 * t2 + .018203 * t3) * rad / 3600;
    const theta = (2004.3109 * t - .42665 * t2 - .041833 * t3) * rad / 3600;
    const sinTheta = Math.sin(theta);
    const cosTheta = Math.cos(theta);
    const lst = wrap(280.46061837 + 360.98564736629 * days + .000387933 * t2 - t3 / 38710000 + longitude) * rad;
    const sinLat = Math.sin(latitude * rad);
    const cosLat = Math.cos(latitude * rad);

    return (ra, dec) => {
      const rightAscension = ra * rad + zeta;
      const sinDec = Math.sin(dec * rad);
      const cosDec = Math.cos(dec * rad);
      const a = cosDec * Math.sin(rightAscension);
      const b = cosTheta * cosDec * Math.cos(rightAscension) - sinTheta * sinDec;
      const c = sinTheta * cosDec * Math.cos(rightAscension) + cosTheta * sinDec;
      const apparentDec = Math.asin(clamp(c, -1, 1));
      const hourAngle = lst - (Math.atan2(a, b) + z);

      const east = -Math.cos(apparentDec) * Math.sin(hourAngle);
      const north = Math.sin(apparentDec) * cosLat - Math.cos(apparentDec) * Math.cos(hourAngle) * sinLat;
      const up = Math.sin(apparentDec) * sinLat + Math.cos(apparentDec) * Math.cos(hourAngle) * cosLat;
      const radius = Math.acos(clamp(up, -1, 1)) / (Math.PI / 2);
      const bearing = Math.atan2(east, north);
      return [-radius * Math.sin(bearing), -radius * Math.cos(bearing), radius];
    };
  }

  function localFrame(ra, dec) {
    const longitude = ra * rad;
    const latitude = dec * rad;
    return (otherRa, otherDec) => {
      const delta = otherRa * rad - longitude;
      const otherLatitude = otherDec * rad;
      const cos = Math.cos(otherLatitude);
      return [
        -cos * Math.sin(delta),
        (Math.cos(latitude) * Math.sin(otherLatitude) - Math.sin(latitude) * cos * Math.cos(delta)) * -1,
      ];
    };
  }

  function separation(a, b) {
    return Math.acos(clamp(
      Math.sin(a[2] * rad) * Math.sin(b[2] * rad) +
      Math.cos(a[2] * rad) * Math.cos(b[2] * rad) * Math.cos((a[1] - b[1]) * rad),
      -1, 1,
    )) / rad;
  }

  function eveningMonth(ra) {
    const sunRa = wrap(ra - 150) * rad;
    const eclipticLongitude = wrap(Math.atan2(Math.sin(sunRa) / Math.cos(23.44 * rad), Math.cos(sunRa)) / rad);
    const date = new Date(Date.UTC(2025, 2, 20) + eclipticLongitude / 360 * 365.2422 * day);
    return date.getUTCMonth();
  }

  return { clamp, polar, observerFrame, localFrame, separation, eveningMonth };
})();
