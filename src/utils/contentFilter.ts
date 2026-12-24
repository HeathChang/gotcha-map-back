import { ValidationError } from './errors';

// 공개되는 글에 쓸 수 없는 표현. 완벽한 차단이 목적이 아니라 심한 욕설을 거르는 1차 관문이다(나머지는 신고로 처리).
// "동시발매", "임시발행", "시발점"처럼 정상 단어 안에 들어가는 말은 앞뒤 글자를 보고 제외한다.
const BLOCKED_PATTERNS: ReadonlyArray<RegExp> = [
    /씨발|씨팔|쒸발|ㅆㅂ|ㅅㅂ/,
    /(?<![가-힣])시발(?![점역매행송급견표])/,
    /병신|ㅂㅅ|개새끼|개색기|좆|지랄|느금마|니애미|니애비/,
    /섹스|야동|조건만남/,
    /\b(?:fuck|bitch|nigger)/i,
];

export function assertCleanText(...texts: ReadonlyArray<string | null | undefined>): void {
    for (const text of texts) {
        if (text && BLOCKED_PATTERNS.some((pattern) => pattern.test(text))) {
            throw new ValidationError(
                '사용할 수 없는 표현이 있어요. 내용을 고쳐 주세요.',
                'INAPPROPRIATE_CONTENT',
            );
        }
    }
}
