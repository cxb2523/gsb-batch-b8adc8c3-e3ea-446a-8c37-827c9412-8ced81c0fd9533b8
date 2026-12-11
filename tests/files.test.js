import { expect, test } from 'vitest';
import { arrange, dropped, picked, playable, title } from '../src/audio/files.js';

const file = (name, type = '', webkitRelativePath = '') => ({ name, type, webkitRelativePath, size: 1 });

// A drop as the browser hands it over: entries for files, opened on request, and for
// folders, read a batch at a time. One marked `unreadable` fails as a file kept online
// only, or a folder without permission, does.
const nameOf = (path) => path.split('/').at(-1);
const fileEntry = (path, unreadable = false) => ({
  isFile: true,
  isDirectory: false,
  name: nameOf(path),
  fullPath: path,
  file: (done, failed) => (unreadable ? failed(new DOMException('not found', 'NotFoundError')) : done(file(nameOf(path), 'audio/mpeg'))),
});
const folderEntry = (path, entries, unreadable = false) => ({
  isFile: false,
  isDirectory: true,
  name: nameOf(path),
  fullPath: path,
  createReader() {
    let read = false;
    return {
      readEntries(done, failed) {
        if (unreadable) return failed(new DOMException('not readable', 'NotReadableError'));
        done(read ? [] : entries);
        read = true;
      },
    };
  },
});
const drop = (...entries) => ({ items: entries.map((entry) => ({ kind: 'file', webkitGetAsEntry: () => entry })), files: [] });

test('a sound file is told by its type or, without one, by its ending', () => {
  expect(playable(file('a.bin', 'audio/mpeg'))).toBe(true);
  expect(playable(file('a.FLAC'))).toBe(true);
  expect(playable(file('a.m4a', 'audio/x-m4a'))).toBe(true);
  expect(playable(file('cover.jpg', 'image/jpeg'))).toBe(false);
  expect(playable(file('notes.txt'))).toBe(false);
  expect(playable(file('mp3'))).toBe(false);
});

test('files play in the order of a listing, numbers by value, folder by folder', () => {
  const found = [
    { file: file('10 last.mp3'), path: '/album/10 last.mp3' },
    { file: file('2 second.mp3'), path: '/album/2 second.mp3' },
    { file: file('cover.jpg', 'image/jpeg'), path: '/album/cover.jpg' },
    { file: file('1 first.mp3'), path: '/album/1 first.mp3' },
    { file: file('1 other.mp3'), path: '/b side/1 other.mp3' },
  ];
  expect(arrange(found).map((one) => one.name)).toEqual(['1 first.mp3', '2 second.mp3', '10 last.mp3', '1 other.mp3']);
});

test('picked files are arranged by their path where a folder gave them one', () => {
  const list = [file('b.ogg', 'audio/ogg', 'set/2/b.ogg'), file('a.ogg', 'audio/ogg', 'set/10/a.ogg'), file('c.wav', 'audio/wav')];
  expect(picked(list).map((one) => one.name)).toEqual(['c.wav', 'b.ogg', 'a.ogg']);
  expect(picked([file('readme.md')])).toEqual([]);
});

test('a dropped folder plays in order, passing over a file or folder in it that cannot be read', async () => {
  const album = folderEntry('/album', [
    fileEntry('/album/01 one.mp3'),
    fileEntry('/album/02 two.mp3'),
    fileEntry('/album/03 three.mp3', true),
    folderEntry('/album/locked', [fileEntry('/album/locked/01 kept.mp3')], true),
    folderEntry('/album/disc 2', [fileEntry('/album/disc 2/01 more.mp3')]),
    fileEntry('/album/04 four.mp3'),
  ]);
  const list = await dropped(drop(album));
  expect(list.map((one) => one.name)).toEqual(['01 one.mp3', '02 two.mp3', '04 four.mp3', '01 more.mp3']);
});

test('a title is the name without its ending', () => {
  expect(title(file('03 - Song.Name.flac'))).toBe('03 - Song.Name');
  expect(title(file('untitled'))).toBe('untitled');
});
