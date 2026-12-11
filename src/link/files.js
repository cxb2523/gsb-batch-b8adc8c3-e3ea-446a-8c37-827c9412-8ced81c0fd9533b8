// Carries chosen files across the link as bytes, which are moved rather than
// copied when their buffers are named in the transfer list of a post.

// Files to `{ list, transfer }`: post `list` with `transfer` as its transfer list.
export async function toTransfer(files) {
  const list = await Promise.all(Array.from(files, async (file) => ({
    name: file.name,
    type: file.type,
    lastModified: file.lastModified,
    bytes: await file.arrayBuffer(),
  })));
  return { list, transfer: list.map((item) => item.bytes) };
}

// The other end: the list back into files.
export function fromTransfer(list) {
  return list.map(({ name, type, lastModified, bytes }) => new File([bytes], name, { type, lastModified }));
}
