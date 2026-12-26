'use strict';

module.exports = function cacheDates(c) {
  // Cache only pure date conversions. The same dates recur in hundreds of scans.
  for (const method of ['formatDate', 'parseDate']) {
    const convert = c.Utilities[method], cache = new Map();
    c.Utilities[method] = (value, zone, fmt) => {
      const key = [value instanceof Date ? +value : value, zone, fmt].join('|');
      if (!cache.has(key)) cache.set(key, convert(value, zone, fmt));
      const result = cache.get(key);
      return result instanceof Date ? new Date(result) : result;
    };
  }
};
