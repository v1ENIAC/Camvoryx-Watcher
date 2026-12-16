function toggleTheme() {
      const html = document.documentElement;
      const isDark = html.classList.toggle('dark');
      const thumb = document.getElementById('themeThumb');
      thumb.style.transform = isDark ? 'translateX(30px)' : 'translateX(0px)';
    }

    function setAuthMode(mode) {
      state.authMode = mode;
      const loginBtn = document.getElementById('tabLoginBtn');
      const regBtn = document.getElementById('tabRegisterBtn');
      const extra = document.getElementById('registerExtraField');
      const submitText = document.querySelector('#authSubmitBtn span');

      if (mode === 'login') {
        loginBtn.className = 'py-2 text-xs font-bold rounded-[18px] bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm transition';
        regBtn.className = 'py-2 text-xs font-semibold rounded-[18px] text-slate-600 dark:text-slate-400 transition';
        extra.classList.add('hidden');
        submitText.textContent = 'Giriş Yap ve Lobiye Geç';
      } else {
        regBtn.className = 'py-2 text-xs font-bold rounded-[18px] bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm transition';
        loginBtn.className = 'py-2 text-xs font-semibold rounded-[18px] text-slate-600 dark:text-slate-400 transition';
        extra.classList.remove('hidden');
        submitText.textContent = 'Hesap Oluştur ve Lobiye Geç';
      }
    }

    function togglePasswordVisibility() {
      const input = document.getElementById('authPassword');
      input.type = input.type === 'password' ? 'text' : 'password';
    }

    function switchMainSection(target) {
      if (state.isFullscreen && target !== 'stream') {
        setFullscreenMode(false);
      }
      state.activeView = target;

      ['lobby', 'stream', 'settings'].forEach(sec => {
        document.getElementById(`section-${sec}`).classList.add('hidden');
      });
      document.getElementById(`section-${target}`).classList.remove('hidden');

      const navLobby = document.getElementById('nav-lobby');
      const navSettings = document.getElementById('nav-settings');

      if (target === 'settings') {
        navSettings.className = 'py-2 rounded-[18px] bg-sky-500/15 text-sky-600 dark:text-sky-400 flex flex-col items-center gap-0.5 transition';
        navLobby.className = 'py-2 rounded-[18px] text-slate-500 dark:text-slate-400 flex flex-col items-center gap-0.5 transition';
      } else {
        navLobby.className = 'py-2 rounded-[18px] bg-sky-500/15 text-sky-600 dark:text-sky-400 flex flex-col items-center gap-0.5 transition';
        navSettings.className = 'py-2 rounded-[18px] text-slate-500 dark:text-slate-400 flex flex-col items-center gap-0.5 transition';
      }
    }

    function setStreamConnectionState(newState) {
      state.streamState = newState;
      ['connecting', 'reconnecting', 'failed'].forEach(k => {
        document.getElementById(`streamOverlay-${k}`).classList.add('hidden');
      });

      const pill = document.getElementById('streamConnPill');
      const dot = document.getElementById('streamConnDot');
      const text = document.getElementById('streamConnText');

      if (newState === 'connecting') {
        document.getElementById('streamOverlay-connecting').classList.remove('hidden');
        pill.className = 'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-600 dark:text-amber-400';
        dot.className = 'w-1.5 h-1.5 rounded-full bg-amber-500 animate-ping';
        text.textContent = 'Bağlanıyor';
      } else if (newState === 'live') {
        pill.className = 'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400';
        dot.className = 'w-1.5 h-1.5 rounded-full bg-emerald-500 animate-ping';
        text.textContent = 'Canlı';
      } else if (newState === 'reconnecting') {
        document.getElementById('streamOverlay-reconnecting').classList.remove('hidden');
        pill.className = 'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-600 dark:text-amber-400';
        dot.className = 'w-1.5 h-1.5 rounded-full bg-amber-500 animate-bounce';
        text.textContent = 'Yeniden bağlanıyor';
      } else if (newState === 'failed') {
        document.getElementById('streamOverlay-failed').classList.remove('hidden');
        pill.className = 'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold bg-rose-500/15 text-rose-600 dark:text-rose-400';
        dot.className = 'w-1.5 h-1.5 rounded-full bg-rose-500';
        text.textContent = 'Bağlantı Yok';
      }
    }

    function setFullscreenMode(enable) {
      state.isFullscreen = enable;
      const topStatusHeader = document.getElementById('topStatusHeader');
      const appTopBrandBar = document.getElementById('appTopBrandBar');
      const bottomNavBar = document.getElementById('bottomNavBar');
      const streamTopBar = document.getElementById('streamTopBar');
      const streamFooterHint = document.getElementById('streamFooterHint');
      const mainContentArea = document.getElementById('mainContentArea');
      const videoStage = document.getElementById('videoStageContainer');
      const sectionStream = document.getElementById('section-stream');
      const iconExpand = document.getElementById('iconExpand');
      const iconCompress = document.getElementById('iconCompress');
      const btnFs = document.getElementById('btnFullscreen');

      if (enable) {
        topStatusHeader.classList.add('hidden');
        appTopBrandBar.classList.add('hidden');
        bottomNavBar.classList.add('hidden');
        streamTopBar.classList.add('hidden');
        streamFooterHint.classList.add('hidden');

        mainContentArea.classList.remove('px-5', 'pb-4', 'space-y-3');
        mainContentArea.classList.add('p-0', 'h-full');
        sectionStream.classList.remove('space-y-3');
        sectionStream.classList.add('h-full');

        videoStage.classList.remove('rounded-[30px]', 'h-[470px]', 'border');
        videoStage.classList.add('rounded-none', 'h-full', 'w-full', 'border-0');

        iconExpand.classList.add('hidden');
        iconCompress.classList.remove('hidden');
        btnFs.className = 'w-10 h-11 rounded-[18px] bg-sky-500 text-white flex items-center justify-center transition active:scale-95';
      } else {
        topStatusHeader.classList.remove('hidden');
        appTopBrandBar.classList.remove('hidden');
        bottomNavBar.classList.remove('hidden');
        streamTopBar.classList.remove('hidden');
        streamFooterHint.classList.remove('hidden');

        mainContentArea.classList.add('px-5', 'pb-4', 'space-y-3');
        mainContentArea.classList.remove('p-0', 'h-full');
        sectionStream.classList.add('space-y-3');
        sectionStream.classList.remove('h-full');

        videoStage.classList.add('rounded-[30px]', 'h-[470px]', 'border');
        videoStage.classList.remove('rounded-none', 'h-full', 'w-full', 'border-0');

        iconExpand.classList.remove('hidden');
        iconCompress.classList.add('hidden');
        btnFs.className = 'w-10 h-11 rounded-[18px] bg-white/10 hover:bg-white/20 text-slate-200 flex items-center justify-center transition active:scale-95';
      }
    }

    function renderPermissions() {
      const container = document.getElementById('permissionsList');
      container.innerHTML = '';
      let hasMissing = false;

      state.permissions.forEach((perm, idx) => {
        if (!perm.granted) hasMissing = true;
        const row = document.createElement('button');
        row.type = 'button';
        row.onclick = () => openPermissionPrompt(idx);
        row.className = 'w-full py-2.5 flex items-center justify-between gap-2 text-left hover:opacity-85 transition';
        row.innerHTML = `
          <div class="min-w-0">
            <div class="text-xs font-bold text-slate-800 dark:text-slate-100">${perm.name}</div>
            <div class="text-[10px] text-slate-500 dark:text-slate-400 truncate">${perm.desc}</div>
          </div>
          <span class="shrink-0 text-[10px] font-bold px-2.5 py-1 rounded-full ${
            perm.granted
              ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
              : 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
          }">
            ${perm.granted ? 'Verildi' : 'İzin eksik'}
          </span>
        `;
        container.appendChild(row);
      });

      const alertPill = document.getElementById('permAlertPill');
      if (hasMissing) {
        alertPill.classList.remove('hidden');
        alertPill.classList.add('inline-flex');
      } else {
        alertPill.classList.add('hidden');
        alertPill.classList.remove('inline-flex');
      }
    }

    function showToast(msg) {
      const el = document.getElementById('toastBanner');
      el.textContent = msg;
      el.classList.remove('hidden');
      clearTimeout(toastTimeout);
      toastTimeout = setTimeout(() => el.classList.add('hidden'), 2600);
    }
