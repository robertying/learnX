import locationMappings from '../../assets/locationMappings.json';
import { addBuildingName, splitLocation } from 'helpers/location';

const buildings = Object.keys(locationMappings);

describe('splitLocation', () => {
  it.each([
    ['六教6A414', '六教', '6A414'],
    ['四教4102', '四教', '4102'],
    ['东主楼9-105', '东主楼', '9-105'],
    ['东主楼9区105', '东主楼', '9区105'],
    ['李兆基科技大楼A302', '李兆基科技大楼', 'A302'],
    ['FIT楼1-315', 'FIT楼', '1-315'],
    ['罗姆楼-4-101', '罗姆楼', '-4-101'],
    ['主楼(东)301', '主楼', '(东)301'],
    ['  六教 6A414 ', '六教', '6A414'],
    ['建馆 报告厅', '建馆', '报告厅'],
    ['建华/经管新楼A109', '建华/经管新楼', 'A109'],
    ['建华 / 经管新楼 A109', '建华 / 经管新楼', 'A109'],
    ['六教6A414/6A415', '六教', '6A414/6A415'],
  ])('splits %s', (location, building, room) => {
    expect(splitLocation(location)).toEqual({ building, room });
  });

  it('leaves the room empty when there is none', () => {
    expect(splitLocation('陈明游泳馆')).toEqual({
      building: '陈明游泳馆',
      room: '',
    });
  });

  it.each(['6A101', '6A(多媒体教室)', 'Room 101', ''])(
    'leaves the building empty when %j names none',
    location => {
      expect(splitLocation(location)).toEqual({ building: '', room: location });
    },
  );

  it.each(['6A414', 'A302', '9-105', '-4-101'])(
    'takes room %s off every known building',
    room => {
      expect(buildings.map(name => splitLocation(name + room))).toEqual(
        buildings.map(building => ({ building, room })),
      );
    },
  );

  it('keeps every known building whole without a room', () => {
    expect(buildings.map(splitLocation)).toEqual(
      buildings.map(building => ({ building, room: '' })),
    );
  });
});

describe('addBuildingName', () => {
  it.each([
    ['六教6A017', '清华大学第六教学楼 六教6A017'],
    ['李兆基科技大楼A302', '清华大学李兆基科技大楼 李兆基科技大楼A302'],
    [' 射击馆 ', '清华大学射击馆 射击馆'],
    ['建华/经管新楼A109', '清华大学建华楼 建华/经管新楼A109'],
    ['某楼 / 六教 6A017', '清华大学第六教学楼 某楼 / 六教 6A017'],
  ])('adds the full name to %s', (location, expected) => {
    expect(addBuildingName(location)).toBe(expected);
  });

  it('trims and returns unknown locations as they are', () => {
    expect(addBuildingName('  某楼101 ')).toBe('某楼101');
    expect(addBuildingName('101')).toBe('101');
    expect(addBuildingName('')).toBe('');
  });
});
