// The kit's number as shown everywhere: TK-002, or TK-002.3 for the third
// level of kit 2 (models/TrainingKit.js — levels). Takes the kit (any object
// with kitNumber / number, levelNo, groupNumber, or a ready `label`) or just
// a number.
const pad = (n) => (n == null || n === '' ? 'TK-—' : `TK-${String(n).padStart(3, '0')}`);
const fmtKitNo = (x) => {
  if (x && typeof x === 'object') {
    if (x.label) return x.label;
    const own = x.kitNumber != null ? x.kitNumber : x.number;
    if (!x.levelNo) return pad(own);
    return `${pad(x.groupNumber != null ? x.groupNumber : own)}.${x.levelNo}`;
  }
  return pad(x);
};
module.exports = { fmtKitNo };
