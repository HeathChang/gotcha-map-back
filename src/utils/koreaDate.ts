/** 한국 날짜(YYYY-MM-DD). 서버 시간대가 UTC 여도 이용자가 보는 "오늘"과 같게 한다. */
export function koreaDate(daysAgo = 0, now: Date = new Date()): string {
    return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(
        new Date(now.getTime() - daysAgo * 24 * 60 * 60 * 1000),
    );
}
