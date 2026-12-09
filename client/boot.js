// Bright Rainbow — boot: one cheap ensure() tick keeps every feature mounted across React
// re-renders and conversation switches. Paused while hidden.

const tick = () => { BR.safe(EffortSlider.ensure); BR.safe(HudBar.ensure); BR.safe(KoiPond.ensure); };
BR.every(tick, 1500);
tick();

BR.state = () => ({ version: BR.version, effort: EffortSlider.state(), hud: HudBar.state(), koi: KoiPond.state(), settings: BR.settings, debug: { ...BR.debug, game: undefined, soot: undefined, koi: undefined, catGeo: undefined } });
BR.refreshQuota = () => HudBar.refresh(true);
