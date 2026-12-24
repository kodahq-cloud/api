import '@testing-library/jest-dom/vitest';

// Polyfill Range and Selection methods for CodeMirror 6 in JSDOM
if (typeof window !== 'undefined') {
  if (!document.createRange) {
    document.createRange = () => {
      const range = new Range();
      return range;
    };
  }

  Range.prototype.getClientRects = function () {
    return {
      item: () => null,
      length: 0,
      [Symbol.iterator]: function* () {},
    } as any;
  };

  Range.prototype.getBoundingClientRect = function () {
    return {
      top: 0,
      bottom: 0,
      left: 0,
      right: 0,
      width: 0,
      height: 0,
      x: 0,
      y: 0,
      toJSON: () => {},
    } as any;
  };
}
