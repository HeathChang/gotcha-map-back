import { assertCleanText } from '../../src/utils/contentFilter';
import { koreaDate } from '../../src/utils/koreaDate';

describe('assertCleanText', () => {
    it.each(['씨발 비싸네', '아 시발', '병신같은 매장', 'ㅅㅂ', 'What the FUCK'])('심한 욕설을 막는다: %s', (text) => {
        expect(() => assertCleanText('정상', text)).toThrow('사용할 수 없는 표현');
    });
    it.each(['전국 동시발매 상품', '임시발매 중', '다시 발견했어요', '여기가 시발점', '아직 못 보지 못한 신상', '자지러지게 귀여움', '', null, undefined])(
        '정상 문장은 통과한다: %s',
        (text) => {
            expect(() => assertCleanText(text)).not.toThrow();
        },
    );
});

describe('koreaDate', () => {
    it('UTC 로는 전날이어도 한국 날짜를 준다', () => {
        expect(koreaDate(0, new Date('2026-12-23T15:30:00Z'))).toBe('2026-12-24');
        expect(koreaDate(30, new Date('2026-12-23T15:30:00Z'))).toBe('2026-11-24');
    });
});
