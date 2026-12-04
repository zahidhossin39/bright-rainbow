// Bright Rainbow — boot: one cheap ensure() tick (two querySelectors) keeps both
// features mounted across React re-renders and conversation switches. Paused while hidden.

const tick = () => { BR.safe(EffortSlider.ensure); BR.safe(QuotaChips.ensure); };
BR.every(tick, 1500);
tick();

BR.state = () => ({ version: BR.version, effort: EffortSlider.state(), quota: QuotaChips.state(), debug: BR.debug });
BR.refreshQuota = () => QuotaChips.refresh(true);
