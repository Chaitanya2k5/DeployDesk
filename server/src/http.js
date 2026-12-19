export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function check(condition, message, status = 400) {
  if (!condition) throw new ApiError(status, message);
}

export function found(value) {
  check(value, 'Resource not found.', 404);
  return value;
}

export function id(value) {
  check(typeof value === 'string' && /^[a-f\d]{24}$/.test(value), 'Invalid resource ID.');
  return value;
}

export function fields(body, allowed) {
  check(
    body &&
      typeof body === 'object' &&
      !Array.isArray(body) &&
      Object.keys(body).length &&
      Object.keys(body).every((key) => allowed.includes(key)),
    'Missing or unsupported fields.',
  );
  return body;
}

export function text(value, label, max = 80, min = 0) {
  check(
    typeof value === 'string' &&
      value.trim().length >= min &&
      value.trim().length <= max &&
      !/[\u0000-\u0008\u000b-\u001f]/.test(value),
    'Invalid ' + label + '.',
  );
  return value.trim();
}

export function choice(value, options) {
  check(options.includes(value), 'Choose a valid option.');
  return value;
}

export function link(value) {
  if (value === '') return '';
  const url = URL.parse(text(value, 'URL', 500));
  check(
    url?.protocol === 'https:' &&
      /^https:\/\/[^/]/i.test(value.trim()) &&
      !/[\\\s?#]/.test(value.trim()) &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash &&
      !url.port &&
      /^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/.test(url.hostname) &&
      !/\.(localhost|internal|local|home|lan|arpa)$/.test(url.hostname),
    'Use an HTTPS URL without credentials, query, port or fragment.',
  );
  return url.href;
}

export function pageOptions(query) {
  const { page = '1', limit = '12' } = query;
  check(
    [page, limit].every((n) => typeof n === 'string' && /^[1-9]\d{0,4}$/.test(n)) && +limit <= 50,
    'Invalid pagination.',
  );
  return { page: +page, limit: +limit, skip: (+page - 1) * +limit };
}

export async function list(model, filter, query, sort = { createdAt: -1, _id: -1 }) {
  const { page, limit, skip } = pageOptions(query);
  const [items, total] = await Promise.all([
    model.find(filter).sort(sort).skip(skip).limit(limit),
    model.countDocuments(filter),
  ]);
  return { items, total, page, limit };
}
