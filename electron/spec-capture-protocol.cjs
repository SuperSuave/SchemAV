function findSpecCaptureUrl(args) {
  if (!Array.isArray(args)) return '';
  return args.find((arg) => typeof arg === 'string' && /^schemav:\/\//i.test(arg)) || '';
}

function createPendingSpecCapture() {
  let pending = '';
  return {
    set(url) {
      if (typeof url === 'string' && /^schemav:\/\//i.test(url)) pending = url;
    },
    peek() {
      return pending;
    },
    take() {
      const url = pending;
      pending = '';
      return url;
    },
  };
}

module.exports = { findSpecCaptureUrl, createPendingSpecCapture };
