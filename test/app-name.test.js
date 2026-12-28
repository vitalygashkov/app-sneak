import { describe, expect, it } from 'vitest';
import { parseAppName } from '../src/app-name.js';

describe('parseAppName', () => {
  it('parses bank and non-bank app names from Pepper comment text', () => {
    expect(parseAppName('Т бизнес')).toBe('Т-Бизнес');
    expect(parseAppName('Т-Банк Бизнес')).toBe('Т-Бизнес');
    expect(parseAppName('Т-Банк Инвестиции')).toBe('Т-Инвестиции');
    expect(parseAppName('Т - банк')).toBe('Т-Банк');
    expect(parseAppName('Жёлтый банк')).toBe('Т-Банк');
    expect(parseAppName('Т-Инвестиции - FuellnTime')).toBe('Т-Инвестиции');
    expect(parseAppName('Новый красный банк - А')).toBe('Альфа-Банк');
    expect(parseAppName('А-Бизнес')).toBe('Альфа-Бизнес');
    expect(parseAppName('Альфа Инвестиции (Ход вверх)')).toBe('Альфа-Инвестиции');
    expect(parseAppName('Сбербанк Онлайн - Вслед')).toBe('Сбер');
    expect(parseAppName('Зелёный банк')).toBe('Сбер');
    expect(parseAppName('Сбер звук')).toBe('СберЗвук');
    expect(parseAppName('Зелёные инвестиции')).toBe('СберИнвестиции');
    expect(parseAppName('Совкомбанк Бизнес (МОБАЙЛ ЧЕК)')).toBe('Совкомбанк Бизнес');
    expect(parseAppName('Совок')).toBe('Халва – Совкомбанк');
    expect(parseAppName('Рокет Банк (Блум)')).toBe('Рокетбанк');
    expect(parseAppName('Газпромбанк Инвестиции ИвентГо')).toBe('Газпромбанк Инвестиции');
    expect(parseAppName('Газпром Инвестиции')).toBe('Газпромбанк Инвестиции');
    expect(parseAppName('ВТБ Инвестиции (Kafario)')).toBe('ВТБ Инвестиции');
    expect(parseAppName('ВТБ бизнес')).toBe('ВТБ Бизнес');
    expect(parseAppName('ВТБ банк')).toBe('ВТБ');
    expect(parseAppName('новый Макс на айфон')).toBe('MAX');
    expect(parseAppName('ВК все регионы')).toBe('VK');
    expect(parseAppName('VK Музыка (Аудиотропа)')).toBe('VK Музыка');
    expect(parseAppName('ВК Видео')).toBe('VK Видео');
    expect(parseAppName('VK Video')).toBe('VK Видео');
    expect(parseAppName('Альфа Банк Беларусь')).toBe('Альфа-Банк Беларусь');
    expect(parseAppName('Питер тройка')).toBe('Тройка');
    expect(parseAppName('Дом РФ')).toBe('ДОМ.РФ');
    expect(parseAppName('Точка Банк (Breathio)')).toBe('Точка Банк');
    expect(parseAppName('УБРиР - РУбли')).toBe('УБРиР');
    expect(parseAppName('Fинуслуги')).toBe('Финуслуги');
    expect(parseAppName('РСХБ')).toBe('Россельхозбанк');
    expect(parseAppName('АВИТО(ANERO)')).toBe('Авито');
    expect(parseAppName('Yota (Atoy)')).toBe('Yota');
  });

  it('does not false-match substrings, conjunctions, or raw 4PDA HTML/URLs', () => {
    expect(parseAppName('iPhone 16 Pro Max')).toBeUndefined();
    expect(parseAppName('максимально быстрое приложение')).toBeUndefined();
    expect(parseAppName('интернет бизнес')).toBeUndefined();
    expect(parseAppName('ссылка')).toBeUndefined();
    expect(parseAppName('ВТБ обновился, а бизнес версия позже')).toBe('ВТБ');
    expect(parseAppName('<a href="https://apps.apple.com/ru/app/premier-calc/id123">скачать</a>')).toBeUndefined();
    expect(parseAppName('подробнее https://vk.com/club1 и vk.com/club2')).toBeUndefined();
  });
});
