import { describe, expect, it } from 'vitest';
import { searchPeople } from './personSearch';

const people = [
  { id: '1', name: 'สมชาย ใจดี', position: 'ผู้จัดการ', departmentName: 'Claims', email: 'somchai.ja@example.com' },
  { id: '2', name: 'สมหญิง ใจงาม', position: 'เจ้าหน้าที่', departmentName: 'Information Technology', email: 'somying.ja@example.com' },
  { id: '3', name: 'วิชัย มั่นคง', position: 'ผู้จัดการฝ่าย', departmentName: 'Information Technology', email: 'wichai.mu@example.com' },
];
const found = (query: string) => searchPeople(people, query).map(p => p.id);

describe('searchPeople', () => {
  it('finds by a part of the name, the position, the department or the email, in any letter case', () => {
    expect(found('หญิง')).toEqual(['2']);
    expect(found('เจ้าหน้าที่')).toEqual(['2']);
    expect(found('claims')).toEqual(['1']);
    expect(found('WICHAI')).toEqual(['3']);
  });

  it('every word must match, in any order', () => {
    expect(found('technology ผู้จัดการ')).toEqual(['3']);
    expect(found('ใจ  สม')).toEqual(['1', '2']);
    expect(found('สมชาย technology')).toEqual([]);
  });

  it('who has it in the name comes before who has it elsewhere', () => {
    const list = [
      { name: 'ก', position: 'ผู้ช่วยวิชัย', email: '' },
      { name: 'วิชัย', position: '', email: '' },
    ];
    expect(searchPeople(list, 'วิชัย').map(p => p.name)).toEqual(['วิชัย', 'ก']);
  });

  it('nothing typed gives everyone, in the order given', () => {
    expect(found('  ')).toEqual(['1', '2', '3']);
  });
});
