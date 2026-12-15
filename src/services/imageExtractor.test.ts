import { describe, expect, it } from 'vitest';
import { parseOcrProductText } from './imageExtractor';

describe('parseOcrProductText', () => {
  it('extracts store, fuel item, unit price, and total from Hungarian ORLEN receipt', () => {
    const receipt = `
ORLEN HUNGARY KFT.
1112 BUDAPEST BOLDIZSÁR UTCA 2.
ORLEN BP. MÉTA U.
1194 BUDAPEST MÉTA UTCA 169172/115.
ADÓSZÁM: 13100595-2-44
----------NEM ADÓÜGYI BIZONYLAT----------
ÜZEMANYAGKÁRTYÁS
ÉRTÉKESÍTÉSI BIZONYLAT
BIZONYLATSZÁM: UK/A23409677/1832/00017
VEVŐ:
UNION TANK ECKSTEIN GMBH & CO. KG
63801 KLEINOSTHEIM, KLEINOSTHEIM UTCA 1.
ADÓSZÁM: 30049479-2-51
CIKKSZÁM MENNY. ME. EGYSÉGÁR
MEGNEVEZÉS ÉRTÉK/ÁFA
1 32,4 l x 569 Ft
EFECTA 95 #NB# 18 436 C00
[KÚTOSZLOP 1]
ÖSSZEG 18 436 Ft
ENG. KÓD: 589289
PÉNZTÁROS: C. KATA
`;
    const parsed = parseOcrProductText(receipt);
    expect(parsed.storeName).toBe('ORLEN HUNGARY KFT.');
    expect(parsed.name).toBe('Gasoline (EFECTA 95)');
    expect(parsed.unitPrice).toBe('569 Ft');
    expect(parsed.totalPrice).toBe('18 436 Ft');
    expect(parsed.sizeLabel).toBe('32.4l');
  });

  it('extracts store, item, unit price, and total from standard EUR receipt', () => {
    const receipt = `
ALDI SUED
Espresso Beans 1 kg €8.99
TOTAL €8.99
`;
    const parsed = parseOcrProductText(receipt);
    expect(parsed.storeName).toBe('ALDI SUED');
    expect(parsed.name).toContain('Espresso Beans');
    expect(parsed.unitPrice).toBe('€8.99');
    expect(parsed.totalPrice).toBe('€8.99');
  });

  it('ignores garbled buyer company and reads noisy Ft prices without VEVO header', () => {
    const receipt = `
RLEN BR
NION TANK ECKSTEIN GMBH & LD. k he
1 32,4 I x 569 Et
EFECTA 95 #NB# 18 436 C00
0SSZEG 18 436
`;
    const parsed = parseOcrProductText(receipt);
    expect(parsed.storeName).toBe('RLEN BR');
    expect(parsed.name).toBe('Gasoline (EFECTA 95)');
    expect(parsed.unitPrice).toBe('569 Ft');
    expect(parsed.totalPrice).toBe('18 436 Ft');
  });
});
