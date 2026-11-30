
    'use strict';

    if (!window.supabase || typeof SUPABASE_CONFIG === 'undefined' || !SUPABASE_CONFIG.URL || !SUPABASE_CONFIG.KEY) {
      document.body.insertAdjacentHTML('afterbegin', '<div class="bg-red-100 text-red-800 p-3 text-sm text-center">Không đọc được cấu hình Supabase. Hãy kiểm tra file config.js.</div>');
    }
    const supabaseClient = window.supabase.createClient(SUPABASE_CONFIG.URL, SUPABASE_CONFIG.KEY);
    let isDeletingDocument = false;
    let currentUser = null;
    let currentDocId = null;
    let autoSaveTimer = null;
    let loadingInterval = null;
    let batchResults = [];
    let activeBatchIndex = -1;
    let currentObjectUrl = null;
    let currentImageFile = null;
    let currentImagePath = null;
    let saveInProgress = null;
    let batchSwitchQueue = Promise.resolve();

    const Toast = Swal.mixin({ toast: true, position: 'top-end', showConfirmButton: false, timer: 3000, timerProgressBar: true });
    const zoom = mediumZoom('#imagePreview', { margin: 40, background: 'rgba(0,0,0,.4)' });
    const loadingSteps = ['Đang kiểm tra chất lượng và căn chỉnh ảnh...', 'Đang định vị vùng thông tin và bảng điểm...', 'Đang nhận diện chữ và điểm số...', 'Đang rà soát các vùng có thể sai lệch...', 'Đang tổng hợp kết quả OCR...'];
    const $ = id => document.getElementById(id);

    const PAGE = document.body.dataset.page || 'home';

    window.addEventListener('DOMContentLoaded', async () => {
      const { data, error } = await supabaseClient.auth.getSession();

      if (error) {
        console.error('Không lấy được phiên đăng nhập:', error.message);
      }

      updateAuthUI(data?.session?.user || null);

      supabaseClient.auth.onAuthStateChange((_event, session) => {
        updateAuthUI(session?.user || null);
      });

      // Chỉ trang kết quả mới tự mở học bạ theo ID trên URL.
      if (PAGE === 'result') {
        const params = new URLSearchParams(window.location.search);
        const docId = params.get('id');

        if (docId) {
          await loadDocument(docId);
        } else {
          Swal.fire({
            icon: 'warning',
            title: 'Chưa chọn học bạ',
            text: 'Vui lòng quay lại trang chủ và nhận diện học bạ.'
          });
        }
      }
    });

    function updateAuthUI(user) {
      currentUser = user;
      $('loginBtn').classList.toggle('hidden', !!user);
      $('userInfo').classList.toggle('hidden', !user);
      $('userInfo').classList.toggle('flex', !!user);
      $('saveBadge').classList.toggle('hidden', !user);
      if (user) { $('userEmail').textContent = (user.email || '').split('@')[0]; $('userAvatar').textContent = (user.email || 'U').charAt(0).toUpperCase(); }
    }
    // function openAuthModal() {
    //   Swal.fire({title:'Chào mừng bạn',html:`<div class="text-left space-y-4"><p class="text-sm text-gray-500">Đăng nhập để quản lý và số hóa học bạ.</p><label class="block text-sm font-medium">Email<input id="authEmail" type="email" class="swal2-input" placeholder="name@example.com" style="margin:8px 0;width:100%"></label><label class="block text-sm font-medium">Mật khẩu<input id="authPassword" type="password" class="swal2-input" placeholder="Tối thiểu 6 ký tự" style="margin:8px 0;width:100%"></label></div>`,showCancelButton:true,showCloseButton:true,showDenyButton:true,confirmButtonText:'Đăng nhập',denyButtonText:'Tạo tài khoản',cancelButtonText:'Đóng',confirmButtonColor:'#0071E3',denyButtonColor:'#34C759',preConfirm:async()=>{const email=$('authEmail').value.trim(),password=$('authPassword').value;if(!email||!password){Swal.showValidationMessage('Vui lòng nhập email và mật khẩu');return false;}const {error}=await supabaseClient.auth.signInWithPassword({email,password});if(error){Swal.showValidationMessage(error.message);return false;}return true;},preDeny:async()=>{const email=$('authEmail').value.trim(),password=$('authPassword').value;if(!email||!password){Swal.showValidationMessage('Vui lòng nhập email và mật khẩu');return false;}if(password.length<6){Swal.showValidationMessage('Mật khẩu phải từ 6 ký tự trở lên');return false;}const {error}=await supabaseClient.auth.signUp({email,password});if(error){Swal.showValidationMessage(error.message);return false;}return true;}}).then(r=>{if(r.isConfirmed)Toast.fire({icon:'success',title:'Đăng nhập thành công'});else if(r.isDenied)Toast.fire({icon:'success',title:'Đã gửi yêu cầu đăng ký'});});
    // }


    function openAuthModal() {
      Swal.fire({
        title: 'Đăng nhập EduScan',
        html: `
      <div class="text-left space-y-4">

        <p class="text-sm text-gray-500 text-center mb-5">
          Đăng nhập để số hóa học bạ và quản lý lịch sử của bạn.
        </p>

        <label class="block text-sm font-semibold text-gray-700">
          Địa chỉ email
          <input id="authEmail"
            type="email"
            class="swal2-input"
            placeholder="example@gmail.com"
            style="
              display:block;
              width:100%;
              margin:8px 0 0;
              height:46px;
              border:1px solid #E5E7EB;
              border-radius:10px;
              font-size:14px;
              box-shadow:none;
              padding:0 14px;
              box-sizing:border-box;
            ">
        </label>

        <label class="block text-sm font-semibold text-gray-700">
          Mật khẩu
          <input id="authPassword"
            type="password"
            class="swal2-input"
            placeholder="Nhập mật khẩu của bạn"
            style="
              display:block;
              width:100%;
              margin:8px 0 0;
              height:46px;
              border:1px solid #E5E7EB;
              border-radius:10px;
              font-size:14px;
              box-shadow:none;
              padding:0 14px;
              box-sizing:border-box;
            ">
        </label>

        <p class="text-xs text-gray-400 text-center pt-1">
          Chưa có tài khoản? Chọn Tạo tài khoản mới bên dưới.
        </p>

      </div>
    `,

        showCancelButton: false,
        showDenyButton: true,
        showCloseButton: true,
        confirmButtonText: 'Đăng nhập',
        denyButtonText: 'Tạo tài khoản mới',
        buttonsStyling: false,

        customClass: {
          popup: 'rounded-2xl p-6',
          title: 'text-xl font-bold text-gray-900',
          htmlContainer: 'text-gray-600',
          actions: 'w-full flex flex-col gap-2 mt-5',
          confirmButton: 'w-full rounded-xl px-5 py-3 text-sm font-semibold text-white bg-[#0071E3] hover:bg-[#0062CC] transition-colors',
          denyButton: 'w-full rounded-xl px-5 py-3 text-sm font-semibold text-[#0071E3] bg-[#EAF3FF] hover:bg-[#DCEBFF] transition-colors',
          //cancelButton: 'w-full rounded-xl px-5 py-3 text-sm font-medium text-gray-600 bg-gray-100 hover:bg-gray-200 transition-colors'
        },

        reverseButtons: false,

        preConfirm: async () => {
          const email = $('authEmail').value.trim();
          const password = $('authPassword').value;

          if (!email || !password) {
            Swal.showValidationMessage('Vui lòng nhập email và mật khẩu');
            return false;
          }

          const { error } = await supabaseClient.auth.signInWithPassword({
            email,
            password
          });

          if (error) {
            Swal.showValidationMessage('Email hoặc mật khẩu không chính xác');
            return false;
          }

          return true;
        }

      }).then(result => {

        if (result.isConfirmed) {
          Toast.fire({
            icon: 'success',
            title: 'Đăng nhập thành công'
          });

        } else if (result.isDenied) {
          openRegisterModal();
        }

      });
    }



    async function openRegisterModal() {
      let needsEmailConfirmation = false;

      const result = await Swal.fire({
        title: 'Tạo tài khoản EduScan',
        html: `
      <div class="text-left space-y-4">
        <p class="text-sm text-gray-500 text-center mb-5">
          Đăng ký tài khoản để sử dụng EduScan và lưu trữ lịch sử số hóa học bạ.
        </p>

        <label class="block text-sm font-semibold text-gray-700">
          Địa chỉ email
          <input id="registerEmail" type="email"
            class="swal2-input"
            placeholder="example@gmail.com"
            style="display:block;width:100%;margin:8px 0 0;height:46px;border:1px solid #E5E7EB;border-radius:10px;font-size:14px;box-shadow:none;padding:0 14px;box-sizing:border-box;">
        </label>

        <label class="block text-sm font-semibold text-gray-700">
          Mật khẩu
          <input id="registerPassword" type="password"
            class="swal2-input"
            placeholder="Ít nhất 6 ký tự"
            style="display:block;width:100%;margin:8px 0 0;height:46px;border:1px solid #E5E7EB;border-radius:10px;font-size:14px;box-shadow:none;padding:0 14px;box-sizing:border-box;">
        </label>

        <label class="block text-sm font-semibold text-gray-700">
          Xác nhận mật khẩu
          <input id="confirmPassword" type="password"
            class="swal2-input"
            placeholder="Nhập lại mật khẩu"
            style="display:block;width:100%;margin:8px 0 0;height:46px;border:1px solid #E5E7EB;border-radius:10px;font-size:14px;box-shadow:none;padding:0 14px;box-sizing:border-box;">
        </label>

        <p class="text-xs text-gray-400 text-center pt-1">
          Sử dụng email để nhận liên kết xác nhận tài khoản.
        </p>
      </div>
    `,

        showCancelButton: false,
        showCloseButton: true,
        confirmButtonText: 'Tạo tài khoản',
        buttonsStyling: false,
        customClass: {
          popup: 'rounded-2xl p-6',
          title: 'text-xl font-bold text-gray-900',
          htmlContainer: 'text-gray-600',
          actions: 'w-full flex flex-col gap-2 mt-5',
          confirmButton: 'w-full rounded-xl px-5 py-3 text-sm font-semibold text-white bg-[#0071E3] hover:bg-[#0062CC] transition-colors',
          cancelButton: 'w-full rounded-xl px-5 py-3 text-sm font-medium text-[#0071E3] bg-[#EAF3FF] hover:bg-[#DCEBFF] transition-colors'
        },

        preConfirm: async () => {
          const email = $('registerEmail').value.trim();
          const password = $('registerPassword').value;
          const confirmPassword = $('confirmPassword').value;

          if (!email || !password || !confirmPassword) {
            Swal.showValidationMessage('Vui lòng điền đầy đủ thông tin');
            return false;
          }

          if (password.length < 6) {
            Swal.showValidationMessage('Mật khẩu phải có ít nhất 6 ký tự');
            return false;
          }

          if (password !== confirmPassword) {
            Swal.showValidationMessage('Mật khẩu nhập lại không khớp');
            return false;
          }

          const { data, error } = await supabaseClient.auth.signUp({
            email,
            password
          });

          if (error) {
            Swal.showValidationMessage(error.message);
            return false;
          }

          needsEmailConfirmation = !data.session;
          return true;
        }
      });

      if (result.isConfirmed) {
        if (needsEmailConfirmation) {
          await Swal.fire({
            icon: 'success',
            title: 'Đăng ký thành công',
            text: 'Vui lòng kiểm tra email và nhấn vào liên kết xác nhận trước khi đăng nhập.',
            confirmButtonText: 'Đã hiểu',
            confirmButtonColor: '#0071E3'
          });
        } else {
          Toast.fire({
            icon: 'success',
            title: 'Tạo tài khoản thành công'
          });
        }
      }
      else if (result.dismiss === Swal.DismissReason.cancel) {
        openAuthModal();
      }
    }


    async function handleLogout() {
      if (currentUser && $('scoreTable').rows.length) { clearTimeout(autoSaveTimer); await saveCurrentDocument(); }
      const { error } = await supabaseClient.auth.signOut();
      if (error) return Swal.fire('Lỗi đăng xuất', error.message, 'error');
      currentDocId = null; activeBatchIndex = -1; batchResults = []; resetToInitialState(); updateAuthUI(null); Toast.fire({ icon: 'info', title: 'Đã đăng xuất' });
    }
    function resetToInitialState() {
      ['inputHoTen', 'inputLop', 'inputNamHoc', 'inputBan'].forEach(id => $(id).value = '');
      $('scoreTable').replaceChildren(); $('resultContainer').classList.add('hidden'); $('warningContainer').classList.add('hidden'); $('warningList').replaceChildren();
      $('batchResultsContainer').classList.add('hidden'); $('batchResultsList').replaceChildren();
      try { zoom.detach('#imagePreview'); } catch (e) { }
      $('imagePreview').src = ''; currentImageFile = null; currentImagePath = null; if (currentObjectUrl) { URL.revokeObjectURL(currentObjectUrl); currentObjectUrl = null; }
    }
    function setSaveStatus(state, message) {
      const icon = $('saveBadgeIcon');
      if (state === 'saving') icon.className = 'fa-solid fa-spinner fa-spin text-[#0071E3]';
      else if (state === 'error') icon.className = 'fa-solid fa-cloud-exclamation text-[#FF3B30]';
      else icon.className = 'fa-solid fa-cloud text-[#34C759]';
      $('saveBadgeText').textContent = message;
    }
    function triggerAutoSave() {
      if (!currentUser || !$('scoreTable').rows.length) return;

      clearTimeout(autoSaveTimer);

      if (!validateScoreTable()) {
        setSaveStatus('error', 'Dữ liệu không hợp lệ');
        return;
      }

      setSaveStatus('saving', 'Đang lưu...');

      autoSaveTimer = setTimeout(() => {
        saveCurrentDocument();
      }, 1200);
    }
    function readTableData() {
      const table = $('scoreTable');
      const headerRow = table.querySelector('thead tr');
      if (!headerRow) return { headers: [], rows: [] };
      const headers = Array.from(headerRow.querySelectorAll('th')).slice(0, -1).map(th => { const div = th.querySelector('[contenteditable="true"]'); return (div ? div.innerText : th.innerText).trim(); });
      const rows = Array.from(table.querySelectorAll('tbody tr')).map(tr => Array.from(tr.querySelectorAll('td')).slice(0, -1).map(td => td.innerText.trim()));
      return { headers, rows };
    }
    async function uploadCurrentImage() {
      if (currentImagePath) return currentImagePath;
      if (!currentImageFile) throw new Error('Không tìm thấy ảnh gốc để tải lên Storage.');

      const originalName = currentImageFile.name || 'hocba.jpg';
      const extension = (originalName.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg';
      const fileName = `${Date.now()}_${Math.random().toString(36).slice(2)}.${extension}`;
      const path = `${currentUser.id}/${fileName}`;

      const { error } = await supabaseClient.storage
        .from('hoc-ba-images')
        .upload(path, currentImageFile, {
          upsert: false,
          contentType: currentImageFile.type || 'image/jpeg'
        });

      if (error) throw error;
      currentImagePath = path;
      return path;
    }


    async function saveCurrentDocument() {
      if (!currentUser) return null;
      if (!validateScoreTable()) {
        setSaveStatus('error', 'Dữ liệu không hợp lệ');
        showScoreValidationError();
        return null;
      }
      // Nếu đang lưu thì không chạy thêm một lần lưu song song.
      if (saveInProgress) return saveInProgress;

      // Kiểm tra điểm trước khi lưu


      const tableData = readTableData();
      if (!tableData.headers.length) return null;

      // Tạo ID ngay từ đầu để các lần lưu tiếp theo dùng chung ID.
      if (!currentDocId) {
        currentDocId = crypto.randomUUID();
      }

      const userId = currentUser.id;
      const docId = currentDocId;
      const batchIndex = activeBatchIndex;
      const imageFile = currentImageFile;

      const studentInfo = {
        ho_ten: $('inputHoTen').value.trim(),
        lop: $('inputLop').value.trim(),
        nam_hoc: $('inputNamHoc').value.trim(),
        ban: $('inputBan').value.trim()
      };

      const warnings = Array.from(
        $('warningList').children
      ).map(li => li.textContent);

      saveInProgress = (async () => {
        try {
          let imagePath = currentImagePath;

          if (!imagePath) {
            if (!imageFile) {
              throw new Error('Không tìm thấy ảnh gốc để tải lên Storage.');
            }

            const originalName = imageFile.name || 'hocba.jpg';
            const extension = (
              originalName.split('.').pop() || 'jpg'
            ).toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg';

            // Đường dẫn cố định theo ID học bạ để tránh tải ảnh trùng.
            imagePath = `${userId}/${docId}.${extension}`;

            const { error: uploadError } = await supabaseClient.storage
              .from('hoc-ba-images')
              .upload(imagePath, imageFile, {
                upsert: true,
                contentType: imageFile.type || 'image/jpeg'
              });

            if (uploadError) throw uploadError;

            currentImagePath = imagePath;
          }

          const payload = {
            id: docId,
            user_id: userId,
            image_path: imagePath,
            student_info: studentInfo,
            table_data: tableData,
            warnings: warnings
          };

          // Dùng upsert để cùng một ID chỉ cập nhật, không tạo bản ghi mới.
          const { data, error } = await supabaseClient
            .from('ocr_history')
            .upsert(payload, { onConflict: 'id' })
            .select('id')
            .single();

          if (error) throw error;


          currentDocId = data.id;

          if (
            batchIndex >= 0 &&
            batchResults[batchIndex]
          ) {
            batchResults[batchIndex].docId = data.id;
            batchResults[batchIndex].imagePath = imagePath;
          }

          setSaveStatus('saved', 'Đã lưu lên đám mây');

          return data.id;

        } catch (err) {
          console.error('Lỗi lưu học bạ:', err);

          setSaveStatus('error', 'Lỗi lưu');

          Toast.fire({
            icon: 'error',
            title: 'Không lưu được dữ liệu: ' +
              (err.message || 'Lỗi không xác định')
          });

          return null;
        }
      })();

      try {
        return await saveInProgress;
      } finally {
        saveInProgress = null;
      }
    }

    async function saveBeforeSwitch() {
      clearTimeout(autoSaveTimer);

      if (!$('scoreTable').querySelector('thead tr')) {
        return true;
      }

      const savedId = await saveCurrentDocument();

      if (!savedId) return false;

      if (
        activeBatchIndex >= 0 &&
        batchResults[activeBatchIndex]
      ) {
        batchResults[activeBatchIndex].docId = savedId;
        batchResults[activeBatchIndex].imagePath = currentImagePath;
      }

      return true;
    }
    if (PAGE === 'home') {
        const dropzone = $('dropzone'), fileInput = $('fileInput');




        //dropzone.addEventListener('click',e=>{if(e.target!==fileInput)fileInput.click();});

        let cameraCapturedFiles = [];

        dropzone.addEventListener('click', e => {
  if (e.target === fileInput) return;

  fileInput.click();
});



        fileInput.addEventListener('change', async e => { const files = Array.from(e.target.files || []); fileInput.value = ''; if (files.length > 1) await handleFiles(files); else if (files.length === 1) await handleFile(files[0]); });

        $('cameraInput').addEventListener('change', async e => {
          const file = e.target.files?.[0];
          e.target.value = '';

          if (!file) return;

          const issue = validateFiles([file]);

          if (issue) {
            await Swal.fire({
              icon: 'warning',
              title: 'Ảnh không hợp lệ',
              text: issue
            });
            return;
          }

          cameraCapturedFiles.push(file);

          const result = await Swal.fire({
            icon: 'success',
            title: `Đã chụp ${cameraCapturedFiles.length} ảnh`,
            text: 'Bạn muốn chụp thêm hay bắt đầu nhận diện?',
            showDenyButton: true,
            showCancelButton: true,
            confirmButtonText: 'Chụp tiếp',
            denyButtonText: 'Hoàn tất',
            cancelButtonText: 'Hủy'
          });

          if (result.isConfirmed) {
            $('cameraInput').click();
          } else if (result.isDenied) {
            const files = [...cameraCapturedFiles];
            cameraCapturedFiles = [];
            await handleFiles(files);
          } else {
            cameraCapturedFiles = [];
          }
        });


        ['dragenter', 'dragover', 'dragleave', 'drop'].forEach(name => dropzone.addEventListener(name, e => { e.preventDefault(); e.stopPropagation(); }));
        ['dragenter', 'dragover'].forEach(name => dropzone.addEventListener(name, () => dropzone.classList.add('border-[#0071E3]', 'bg-[#F5F5F7]')));
        ['dragleave', 'drop'].forEach(name => dropzone.addEventListener(name, () => dropzone.classList.remove('border-[#0071E3]', 'bg-[#F5F5F7]')));
        dropzone.addEventListener('drop', async e => { const files = Array.from(e.dataTransfer?.files || []).filter(f => f.type.startsWith('image/')); if (files.length > 1) await handleFiles(files); else if (files.length === 1) await handleFile(files[0]); });
        }

    function startLoadingStatus(count = 1) {
      $('loading').classList.remove('hidden');

      let i = 0;

      $('loadingText').innerHTML = `
        <i class="fa-solid fa-spinner fa-spin mr-2"></i>
        ${count > 1
          ? `Đang xử lý ${count} ảnh học bạ...`
          : loadingSteps[0]
        }
      `;

      clearInterval(loadingInterval);

      if (count === 1) {
        loadingInterval = setInterval(() => {
          i = (i + 1) % loadingSteps.length;

          $('loadingText').innerHTML = `
            <i class="fa-solid fa-spinner fa-spin mr-2"></i>
            ${loadingSteps[i]}
          `;
        }, 2200);
      }
    }   
    function stopLoadingStatus() {
      clearInterval(loadingInterval);
      loadingInterval = null;

      $('loading').classList.add('hidden');
   }    
    function validateFiles(files) {
      if (!files.length) return 'Chưa chọn ảnh nào.';
      const invalid = files.find(f => !f.type.startsWith('image/')); if (invalid) return `File “${invalid.name}” không phải ảnh.`;
      const oversized = files.find(f => f.size > 15 * 1024 * 1024); if (oversized) return `Ảnh “${oversized.name}” vượt quá 15 MB.`;
      return null;
    }
    async function requireLogin() {
      if (currentUser) return true;

      const r = await Swal.fire({
        icon: 'warning',
        title: 'Yêu cầu đăng nhập',
        text: 'Bạn cần đăng nhập trước khi xử lý học bạ.',
        showCancelButton: true,
        confirmButtonText: 'Đăng nhập ngay',
        cancelButtonText: 'Đóng',
        confirmButtonColor: '#0071E3'
      });

      if (r.isConfirmed) openAuthModal();

      return false;
    }   
    function setPreview(file) {
      if (currentObjectUrl) URL.revokeObjectURL(currentObjectUrl);
      currentObjectUrl = URL.createObjectURL(file); $('imagePreview').src = currentObjectUrl;
      try { zoom.detach('#imagePreview'); zoom.attach('#imagePreview'); } catch (e) { }
    }
    function showWarnings(warnings = []) {
      const list = $('warningList'); list.replaceChildren();
      warnings.forEach(w => { const li = document.createElement('li'); li.textContent = String(w); list.appendChild(li); });
      $('warningContainer').classList.toggle('hidden', warnings.length === 0);
    }
    function fillStudentForm(data, file) {
      const info = data.student_info || {};
      $('inputHoTen').value = info.ho_ten || ''; $('inputLop').value = info.lop || ''; $('inputNamHoc').value = info.nam_hoc || ''; $('inputBan').value = info.ban || '';
      showWarnings(Array.isArray(data.warnings) ? data.warnings : []); renderTable(data.table_data || { headers: [], rows: [] });
      if (file) { currentImageFile = file; setPreview(file); }
      $('resultContainer').classList.remove('hidden');
    }
    
async function handleFile(file) {
  if (!file) return;
  if (!await requireLogin()) return;

  const issue = validateFiles([file]);
  if (issue) {
    return Swal.fire({
      icon: 'warning',
      title: 'Không thể tải ảnh',
      text: issue,
      confirmButtonColor: '#0071E3'
    });
  }

  await saveBeforeSwitch();

  activeBatchIndex = -1;
  currentDocId = null;
  currentImagePath = null;
  currentImageFile = null;

  $('batchResultsContainer').classList.add('hidden');
  $('resultContainer').classList.add('hidden');

  //setPreview(file);
  startLoadingStatus(1);

  const fd = new FormData();
  fd.append('file', file);

  try {
    const response = await fetch('/api/process', {
      method: 'POST',
      body: fd
    });

    if (!response.ok) {
      throw new Error(`Lỗi HTTP ${response.status}`);
    }

    const data = await response.json();

    if (!data.success) {
      throw new Error(data.message || 'Không nhận diện được ảnh.');
    }

    fillStudentForm(data, file);
    // Hiển thị kết quả OCR ngay lập tức
    fillStudentForm(data, file);

    // Hủy lần tự động lưu đang chờ
    clearTimeout(autoSaveTimer);

    // Lưu dữ liệu nền, không chờ Supabase phản hồi
    saveCurrentDocument()
      .then(savedId => {
        if (savedId) {
          console.log('Đã lưu học bạ:', savedId);
        } else {
          console.error('Lưu học bạ thất bại.');
        }
      })
      .catch(error => {
        console.error('Lỗi lưu học bạ:', error);
      });

    console.log('Đã hiển thị kết quả OCR.');
  } catch (err) {
    console.error('Lỗi xử lý ảnh:', err);

    Swal.fire({
      icon: 'error',
      title: 'Lỗi xử lý ảnh',
      text: err.message || 'Không thể kết nối máy chủ.',
      confirmButtonColor: '#0071E3'
    });

  } finally {
    stopLoadingStatus();
  }
}

    function isSuccessfulItem(item) { return !!(item && item.success && item.result && (item.result.student_info || item.result.table_data)); }
    async function handleFiles(files) {
      if (!files.length) return; if (!await requireLogin()) return;
      const issue = validateFiles(files); if (issue) return Swal.fire({ icon: 'warning', title: 'Không thể tải ảnh', text: issue, confirmButtonColor: '#0071E3' });
      const saved = await saveBeforeSwitch();
      if (!saved) return;

      activeBatchIndex = -1;
      currentDocId = null;
      currentImagePath = null;
      currentImageFile = null;
      batchResults = [];

      // Xóa dữ liệu học sinh trước đó.
      $('scoreTable').replaceChildren();
      $('warningList').replaceChildren();
      $('warningContainer').classList.add('hidden');

      ['inputHoTen', 'inputLop', 'inputNamHoc', 'inputBan']
        .forEach(id => $(id).value = '');
      $('batchResultsContainer').classList.remove('hidden'); $('batchResultsList').replaceChildren(); $('batchSummary').textContent = 'Đang xử lý...'; $('resultContainer').classList.add('hidden'); startLoadingStatus(files.length);
      const fd = new FormData(); files.forEach(file => fd.append('files', file));
      try {
        const response = await fetch('/api/process-batch', { method: 'POST', body: fd }); if (!response.ok) throw new Error(`Lỗi HTTP ${response.status}`);
        const data = await response.json(); if (!Array.isArray(data.results)) throw new Error('API không trả về danh sách kết quả hợp lệ.');
        batchResults = data.results.map((item, index) => ({ ...item, file: files.find(f => f.name === item.filename) || files[index], docId: null, imagePath: null }));
        renderBatchResults(); const successfulIndex = batchResults.findIndex(isSuccessfulItem);
        Toast.fire({ icon: successfulIndex >= 0 ? 'success' : 'warning', title: `Hoàn tất: ${batchResults.filter(isSuccessfulItem).length}/${batchResults.length} ảnh thành công` });
        if (successfulIndex >= 0) await selectBatchResult(successfulIndex);
        else await Swal.fire({ icon: 'error', title: 'Không xử lý được ảnh nào', text: 'Hãy kiểm tra danh sách lỗi và thử lại.' });
      } catch (err) { console.error('Batch OCR error:', err); Swal.fire({ icon: 'error', title: 'Lỗi xử lý nhiều ảnh', text: err.message || 'Không thể kết nối máy chủ.', confirmButtonColor: '#0071E3' }); }
      finally { stopLoadingStatus(); }
    }

    function renderBatchResults() {
      const list = $('batchResultsList');
      list.replaceChildren();

      const successCount = batchResults.filter(isSuccessfulItem).length;
      $('batchSummary').textContent =
        `${successCount}/${batchResults.length} ảnh thành công`;

      batchResults.forEach((item, index) => {
        const ok = isSuccessfulItem(item);
        const info = item.result?.student_info || {};

        // Không dùng tên file hoặc chuỗi mã dài làm tên hiển thị.
        const rawName = String(info.ho_ten || '').trim();
        const looksLikeFilename =
          /\.(jpg|jpeg|png|webp|heic|pdf)$/i.test(rawName);
        const looksLikeId =
          /^[a-f0-9-]{24,}$/i.test(rawName) ||
          /^[a-z0-9_-]{32,}$/i.test(rawName);

        const name =
          rawName && !looksLikeFilename && !looksLikeId && rawName.length <= 80
            ? rawName
            : `Học sinh ${String(index + 1).padStart(2, '0')}`;

        const active = index === activeBatchIndex;

        const card = document.createElement('button');
        card.type = 'button';
        card.className = [
          'w-full min-w-0 flex items-center gap-3 p-4 rounded-2xl border',
          'text-left transition-all duration-200',
          'focus:outline-none focus:ring-4 focus:ring-blue-100',
          active
            ? 'border-[#0071E3] bg-blue-50 shadow-sm'
            : 'border-[#E5E5EA] bg-white hover:border-[#0071E3] hover:shadow-sm'
        ].join(' ');

        const avatar = document.createElement('div');
        avatar.className = [
          'w-11 h-11 rounded-xl shrink-0 flex items-center justify-center',
          ok ? 'bg-blue-100 text-[#0071E3]' : 'bg-red-100 text-red-600'
        ].join(' ');
        avatar.innerHTML = ok
          ? '<i class="fa-solid fa-user-graduate text-lg"></i>'
          : '<i class="fa-solid fa-triangle-exclamation text-lg"></i>';

        const content = document.createElement('div');
        content.className = 'flex-1 min-w-0';

        const title = document.createElement('div');
        title.className = 'font-semibold text-sm text-[#1D1D1F] truncate';
        title.textContent = name;

        const subtitle = document.createElement('div');
        subtitle.className = 'text-xs text-[#86868B] mt-1 truncate';

        subtitle.textContent = ok
          ? [
            info.lop ? `Lớp ${info.lop}` : '',
            info.nam_hoc || 'Đã nhận diện học bạ'
          ].filter(Boolean).join(' · ')
          : 'Ảnh chưa xử lý thành công';

        content.append(title, subtitle);

        const status = document.createElement('span');
        status.className = [
          'shrink-0 text-[11px] font-semibold px-2.5 py-1.5 rounded-full',
          ok
            ? 'bg-green-50 text-green-700'
            : 'bg-red-50 text-red-600'
        ].join(' ');
        status.textContent = ok ? 'Thành công' : 'Thất bại';

        card.append(avatar, content, status);

        card.addEventListener('click', () => {
          if (ok) {
            selectBatchResult(index);
          } else {
            Swal.fire({
              icon: 'error',
              title: 'Ảnh xử lý thất bại',
              text:
                item.result?.message ||
                item.message ||
                'Hãy thử lại với ảnh rõ hơn.'
            });
          }
        });

        list.appendChild(card);
      });
    }

    function selectBatchResult(index) {
      const task = batchSwitchQueue.then(
        () => selectBatchResultNow(index)
      );

      batchSwitchQueue = task.catch(err => {
        console.error('Lỗi chuyển học sinh:', err);
      });

      return task;
    }

    async function selectBatchResultNow(index) {
      const item = batchResults[index];

      if (!isSuccessfulItem(item)) return;

      // Đã mở học sinh này thì không xử lý lại.
      if (activeBatchIndex === index) return;

      // Lưu học sinh hiện tại trước khi chuyển.
      if (activeBatchIndex >= 0) {
        const saved = await saveBeforeSwitch();

        if (!saved) return;
      }

      activeBatchIndex = index;
      currentDocId = item.docId || null;
      currentImagePath = item.imagePath || null;
      currentImageFile = item.file || null;

      fillStudentForm(item.result, item.file);

      renderBatchResults();

      triggerAutoSave();
    }
    async function clearBatchResults() {
      clearTimeout(autoSaveTimer);

      const saved = await saveBeforeSwitch();
      if (!saved) return;

      batchResults = [];
      activeBatchIndex = -1;

      $('batchResultsContainer').classList.add('hidden');
      $('batchResultsList').replaceChildren();
    }
    function renderTable(tableData) {
      const table = $('scoreTable'); table.replaceChildren(); if (!tableData || !Array.isArray(tableData.headers) || !tableData.headers.length) return;
      const thead = document.createElement('thead'); thead.className = 'bg-white/80 text-[#86868B] text-[11px] font-semibold uppercase tracking-widest sticky top-0 z-10 shadow-sm'; const headRow = document.createElement('tr');
      tableData.headers.forEach((header, index) => { const th = document.createElement('th'); th.className = 'px-3 py-3 font-semibold relative group min-w-[90px]'; if (index === 0) { th.className = 'px-5 py-3 font-semibold min-w-[120px]'; th.textContent = String(header ?? '').trim().toUpperCase(); } else { const div = document.createElement('div'); div.contentEditable = 'true'; div.className = 'editable-header rounded px-2 py-1 pr-6 transition-colors'; div.textContent = String(header ?? '').trim().toUpperCase(); div.addEventListener('input', triggerAutoSave); const del = document.createElement('button'); del.className = 'absolute top-1/2 -translate-y-1/2 right-1 text-[#FF3B30] p-1.5 opacity-0 group-hover:opacity-100'; del.title = 'Xóa cột'; del.innerHTML = '<i class="fa-solid fa-circle-xmark"></i>'; del.onclick = () => deleteColumn(del); th.append(div, del); } headRow.appendChild(th); });
      const deleteTh = document.createElement('th'); deleteTh.className = 'px-3 py-3 text-center w-12'; deleteTh.textContent = 'Xóa'; headRow.appendChild(deleteTh); thead.appendChild(headRow);
      const tbody = document.createElement('tbody'); tbody.className = 'divide-y divide-[#F5F5F7] text-[#1D1D1F]';
      (Array.isArray(tableData.rows) ? tableData.rows : []).forEach(row => {
        const tr = document.createElement('tr'); tr.className = 'hover:bg-[#F5F5F7]/70 group'; (Array.isArray(row) ? row : []).forEach((cell, index) => {
          const td = document.createElement('td');
          const headerName = normalizeScoreHeader(tableData.headers[index]);
          const isAnnualScore = headerName === 'ca nam' || headerName === 'ca nam hoc';
          td.contentEditable = isAnnualScore ? 'false' : 'true';
          td.className = 'px-5 py-3 outline-none focus:bg-white focus:shadow-[inset_0_0_0_2px_#0071E3]';
          if (isAnnualScore) {
            td.classList.add('bg-[#F5F5F7]/60', 'font-medium');
            td.title = 'Điểm cả năm được tự động tính từ HKI và HKII.';
          }
          const value = cell == null || String(cell) === 'nan' ? '' : String(cell);
          td.textContent = value;
          if (index > 0 && !isAnnualScore) {
            const valid = isValidScore(value);

            td.classList.toggle('highlight-error', !valid);

            if (!valid) {
              td.title = 'Điểm không hợp lệ. Vui lòng kiểm tra lại.';
            }
          }

          if (index > 0) {
            td.addEventListener('input', () => {
              handleScoreInput(td);
            });
          } else {
            td.addEventListener('input', triggerAutoSave);
          };
          tr.appendChild(td);
        }); const td = document.createElement('td'); td.className = 'px-3 py-3 text-center'; const btn = document.createElement('button'); btn.className = 'text-[#FF3B30] p-2 opacity-0 group-hover:opacity-100'; btn.innerHTML = '<i class="fa-solid fa-trash-can"></i>'; btn.title = 'Xóa dòng'; btn.onclick = () => deleteRow(btn); td.appendChild(btn); tr.appendChild(td); tbody.appendChild(tr);
      });
      table.append(thead, tbody);
    }
    function addColumn() { const table = $('scoreTable'), head = table.querySelector('thead tr'), rows = table.querySelectorAll('tbody tr'); if (!head) return Toast.fire({ icon: 'warning', title: 'Vui lòng tải học bạ trước' }); const th = document.createElement('th'); th.className = 'px-3 py-3 min-w-[90px] relative group'; const div = document.createElement('div'); div.contentEditable = 'true'; div.className = 'editable-header rounded px-2 py-1 pr-6 text-[#0071E3]'; div.textContent = 'CỘT MỚI'; div.addEventListener('input', triggerAutoSave); const btn = document.createElement('button'); btn.className = 'absolute right-1 top-2 text-red-500'; btn.innerHTML = '<i class="fa-solid fa-circle-xmark"></i>'; btn.onclick = () => deleteColumn(btn); th.append(div, btn); head.insertBefore(th, head.lastElementChild); rows.forEach(row => { const td = document.createElement('td'); td.contentEditable = 'true'; td.className = 'px-5 py-3 bg-blue-50/50'; td.addEventListener('input', triggerAutoSave); row.insertBefore(td, row.lastElementChild); }); triggerAutoSave(); }
    function deleteColumn(btn) { Swal.fire({ title: 'Xóa cột này?', icon: 'warning', showCancelButton: true, confirmButtonColor: '#FF3B30', confirmButtonText: 'Xóa', cancelButtonText: 'Hủy' }).then(r => { if (!r.isConfirmed) return; const th = btn.closest('th'), index = Array.from(th.parentElement.children).indexOf(th); th.remove(); $('scoreTable').querySelectorAll('tbody tr').forEach(row => row.children[index]?.remove()); triggerAutoSave(); }); }
    function addRow() {
      const tbody = $('scoreTable').querySelector('tbody');
      const head = $('scoreTable').querySelector('thead tr');
      if (!tbody || !head) return Toast.fire({ icon: 'warning', title: 'Vui lòng tải học bạ trước' });

      const tr = document.createElement('tr');
      tr.className = 'hover:bg-[#F5F5F7]/70 group';
      const headers = Array.from(head.children).slice(0, -1).map(th => {
        const editableHeader = th.querySelector('[contenteditable="true"]');
        return normalizeScoreHeader(editableHeader ? editableHeader.textContent : th.textContent);
      });

      headers.forEach((header, index) => {
        const td = document.createElement('td');
        const isAnnualScore = header === 'ca nam' || header === 'ca nam hoc';
        td.contentEditable = isAnnualScore ? 'false' : 'true';
        td.className = 'px-5 py-3 outline-none focus:bg-white';
        if (isAnnualScore) {
          td.classList.add('bg-[#F5F5F7]/60', 'font-medium');
          td.title = 'Điểm cả năm được tự động tính từ HKI và HKII.';
        } else if (index > 0) {
          td.addEventListener('input', () => handleScoreInput(td));
        } else {
          td.addEventListener('input', triggerAutoSave);
        }
        tr.appendChild(td);
      });

      const actionCell = document.createElement('td');
      actionCell.className = 'px-3 py-3 text-center';
      const btn = document.createElement('button');
      btn.className = 'text-red-500';
      btn.innerHTML = '<i class="fa-solid fa-trash-can"></i>';
      btn.onclick = () => deleteRow(btn);
      actionCell.appendChild(btn);
      tr.appendChild(actionCell);
      tbody.appendChild(tr);
      triggerAutoSave();
    }
    function deleteRow(btn) { Swal.fire({ title: 'Xóa dòng này?', icon: 'warning', showCancelButton: true, confirmButtonColor: '#FF3B30', confirmButtonText: 'Xóa', cancelButtonText: 'Hủy' }).then(r => { if (r.isConfirmed) { btn.closest('tr').remove(); triggerAutoSave(); } }); }
   // function exportToExcel() { const data = readTableData(); if (!data.headers.length) return Toast.fire({ icon: 'warning', title: 'Không có bảng điểm để xuất' }); const rows = [data.headers, ...data.rows]; const ws = XLSX.utils.aoa_to_sheet(rows); const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'BangDiem'); const name = ($('inputHoTen').value.trim() || 'HocSinh').replace(/[^\p{L}\p{N}_-]+/gu, '_'); XLSX.writeFile(wb, `BangDiem_${name}.xlsx`); }
    function exportToExcel() {
    const data = readTableData();

      if (!data.headers.length) {
          return Toast.fire({
              icon: 'warning',
              title: 'Không có bảng điểm để xuất'
          });
      }

      // Lấy thông tin học sinh
      const hoTen = $('inputHoTen').value.trim();
      const lop = $('inputLop').value.trim();
      const namHoc = $('inputNamHoc').value.trim();
      const ban = $('inputBan').value.trim();

      // Tạo nội dung Excel
      const rows = [
          ['THÔNG TIN HỌC SINH'],
          ['Họ và tên', hoTen],
          ['Lớp', lop],
          ['Năm học', namHoc],
          ['Ban / Chuyên', ban],
          [],
          data.headers,
          ...data.rows
      ];

      const ws = XLSX.utils.aoa_to_sheet(rows);
      const wb = XLSX.utils.book_new();

      XLSX.utils.book_append_sheet(wb, ws, 'BangDiem');

      // Đặt tên file theo học sinh
      const name = (hoTen || 'HocSinh')
          .replace(/[^\p{L}\p{N}_-]+/gu, '_');

      XLSX.writeFile(wb, `BangDiem_${name}.xlsx`);
  }


    function exportBatchToExcel() { const valid = batchResults.filter(isSuccessfulItem); if (!valid.length) return Toast.fire({ icon: 'warning', title: 'Không có kết quả để xuất' }); const wb = XLSX.utils.book_new(); valid.forEach((item, index) => { const info = item.result.student_info || {}, td = item.result.table_data || {}, headers = Array.isArray(td.headers) ? td.headers : [], rows = Array.isArray(td.rows) ? td.rows : []; const aoa = [['Họ và tên', info.ho_ten || ''], ['Lớp', info.lop || ''], ['Năm học', info.nam_hoc || ''], ['Ban / Chuyên', info.ban || ''], [], headers, ...rows]; let sheet = (info.ho_ten || item.filename || `HocSinh${index + 1}`).replace(/[\\/?*\[\]:]/g, ' ').slice(0, 31) || `HocSinh${index + 1}`; let base = sheet, n = 2; while (wb.SheetNames.includes(sheet)) sheet = (base.slice(0, 27) + `_${n++}`).slice(0, 31); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), sheet); }); XLSX.writeFile(wb, 'EduScan_TatCaHocBa.xlsx'); }
    function escapeHtml(value) { return String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
    
    async function loadDocument(id) {
      if (!currentUser) return Swal.fire('Lỗi', 'Vui lòng đăng nhập', 'warning');
      clearTimeout(autoSaveTimer);
      Swal.fire({ title: 'Đang mở...', didOpen: () => Swal.showLoading() });

      const { data, error } = await supabaseClient.from('ocr_history')
        .select('*')
        .eq('id', id)
        .eq('user_id', currentUser.id)
        .single();

      if (error || !data) {
        return Swal.fire('Lỗi', 'Không thể mở dữ liệu này: ' + (error?.message || ''), 'error');
      }

      const { data: signedData, error: imageError } = await supabaseClient.storage
        .from('hoc-ba-images')
        .createSignedUrl(data.image_path, 3600);

      if (imageError || !signedData?.signedUrl) {
        return Swal.fire('Lỗi ảnh', 'Không thể tải ảnh học bạ: ' + (imageError?.message || 'Không tạo được đường dẫn ảnh.'), 'error');
      }

      currentDocId = data.id;
      currentImagePath = data.image_path;
      currentImageFile = null;
      activeBatchIndex = -1;
      $('batchResultsContainer').classList.add('hidden');

      const info = data.student_info || {};
      $('inputHoTen').value = info.ho_ten || '';
      $('inputLop').value = info.lop || '';
      $('inputNamHoc').value = info.nam_hoc || '';
      $('inputBan').value = info.ban || '';

      renderTable(data.table_data || { headers: [], rows: [] });
      showWarnings(Array.isArray(data.warnings) ? data.warnings : []);

      if (currentObjectUrl) { URL.revokeObjectURL(currentObjectUrl); currentObjectUrl = null; }
      try { zoom.detach('#imagePreview'); } catch (e) { }
      $('imagePreview').src = signedData.signedUrl;
      try { zoom.attach('#imagePreview'); } catch (e) { }

      $('resultContainer').classList.remove('hidden');
      setSaveStatus('saved', 'Đã lưu lên đám mây');
      Swal.close();
      Toast.fire({ icon: 'success', title: 'Đã mở học bạ' });
    }

    async function deleteCurrentDocument() {
    if (!currentUser || !currentDocId) {
        return Swal.fire(
            'Không thể xóa',
            'Không tìm thấy học bạ cần xóa.',
            'warning'
        );
    }

    if (isDeletingDocument) return;

    const result = await Swal.fire({
        title: 'Xóa học bạ này?',
        text: 'Học bạ sẽ được chuyển vào trạng thái đã xóa và không còn xuất hiện trong lịch sử.',
        icon: 'warning',
        showCancelButton: true,
        confirmButtonText: 'Xóa học bạ',
        cancelButtonText: 'Giữ lại',
        confirmButtonColor: '#FF3B30',
        reverseButtons: true
    });

    if (!result.isConfirmed) return;

    isDeletingDocument = true;
    clearTimeout(autoSaveTimer);

    const button = $('deleteCurrentDocumentBtn');
    if (button) button.disabled = true;

    try {
        // Đợi thao tác lưu đang chạy hoàn tất.
        if (saveInProgress) {
            await saveInProgress;
        }

        // Lưu các chỉnh sửa mới nhất trước khi xóa.
        const savedId = await saveCurrentDocument();

        if (!savedId) {
            throw new Error('Không thể lưu dữ liệu trước khi xóa.');
        }

        const { data, error } = await supabaseClient
            .from('ocr_history')
            .update({
                deleted_at: new Date().toISOString()
            })
            .eq('id', currentDocId)
            .eq('user_id', currentUser.id)
            .is('deleted_at', null)
            .select('id');

        if (error) throw error;

        if (!data || data.length === 0) {
            throw new Error(
                'Không xóa được học bạ. Hãy kiểm tra quyền UPDATE trong Supabase hoặc trạng thái bản ghi.'
            );
        }

        await Swal.fire({
            icon: 'success',
            title: 'Đã xóa học bạ',
            text: 'Học bạ đã được chuyển khỏi danh sách lịch sử.',
            confirmButtonColor: '#0071E3'
        });

        window.location.href = '/history';

    } catch (error) {
        console.error('Lỗi xóa học bạ:', error);

        Swal.fire({
            icon: 'error',
            title: 'Không thể xóa học bạ',
            text: error.message || 'Đã xảy ra lỗi.',
            confirmButtonColor: '#0071E3'
        });

        isDeletingDocument = false;
        if (button) button.disabled = false;
    }
}

    
// Kiểm tra điểm hợp lệ
function isValidScore(value) {
  const score = String(value).trim();

  // Cho phép bỏ trống điểm
  if (score === '') return true;

  return /^(?:(?:10(?:\.0)?|[0-9](?:\.\d)?)|CĐ|[ĐDdCcMm])$/i.test(score);
}

// Kiểm tra dữ liệu trong lúc nhập
function isAllowedScoreInput(value) {
  return /^(?:(?:10(?:\.0?)?|[0-9](?:\.\d?)?)|CĐ?|[ĐDdCcMm]?)$/i.test(
    String(value).trim()
  );
}


    // Kiểm tra toàn bộ bảng điểm
    function validateScoreTable() {
      const rows = $('scoreTable').querySelectorAll('tbody tr');
      let isValid = true;

      rows.forEach(row => {
        const cells = row.querySelectorAll('td');

        for (let i = 1; i < cells.length - 1; i++) {
          const cell = cells[i];
          const value = cell.textContent.trim();
          const valid = isValidScore(value);

          cell.classList.toggle('highlight-error', !valid);

          if (!valid) {
            cell.title = 'Điểm không hợp lệ (0 - 10).';
            isValid = false;
          } else {
            cell.title = '';
          }
        }
      });

      return isValid;
    }

    // Hiển thị thông báo lỗi
    function showScoreValidationError() {
      const invalidCells = $('scoreTable').querySelectorAll(
        'tbody td.highlight-error'
      );

      Swal.fire({
        icon: 'error',
        title: 'Phát hiện điểm không hợp lệ!',
        html: `
            <p>Hiện có <b>${invalidCells.length}</b> ô điểm không hợp lệ.</p>
            <p style="margin-top:10px">
                Điểm phải từ 0 đến 10, tối đa một chữ số thập phân.
                Không được để trống hoặc nhập ký tự không hợp lệ.
            </p>
            <p>Vui lòng kiểm tra và chỉnh sửa các ô được tô đỏ.</p>
        `,
        confirmButtonText: 'Kiểm tra lại',
        confirmButtonColor: '#0071E3'
      });
    }
    // Chuẩn hóa tên cột để nhận diện HKI, HKII và Cả năm, kể cả khác dấu/hoa thường.
    function normalizeScoreHeader(value) {
      return String(value ?? '')
        .trim()
        .toLocaleLowerCase('vi')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/\s+/g, ' ');
    }

    // Tự tính điểm cả năm = (HKI + 2 * HKII) / 3, làm tròn 1 chữ số.
    function updateAnnualScore(row) {
      if (!row) return;

      const headerCells = Array.from($('scoreTable').querySelectorAll('thead tr th'));
      const headers = headerCells.slice(0, -1).map(th => {
        const editableHeader = th.querySelector('[contenteditable="true"]');
        return normalizeScoreHeader(editableHeader ? editableHeader.textContent : th.textContent);
      });

      const hkiIndex = headers.findIndex(name => name === 'hki' || name === 'hoc ky i');
      const hkiiIndex = headers.findIndex(name => name === 'hkii' || name === 'hoc ky ii');
      const annualIndex = headers.findIndex(name => name === 'ca nam' || name === 'ca nam hoc');
      if (hkiIndex < 0 || hkiiIndex < 0 || annualIndex < 0) return;

      const cells = row.querySelectorAll('td');
      const hkiText = cells[hkiIndex]?.textContent.trim() ?? '';
      const hkiiText = cells[hkiiIndex]?.textContent.trim() ?? '';
      const annualCell = cells[annualIndex];
      if (!annualCell) return;

      // Chỉ tính khi cả hai điểm là số hợp lệ; không ghi đè khi ô đang trống/ký tự đánh giá.
      if (!/^\d+(?:\.\d)?$/.test(hkiText) || !/^\d+(?:\.\d)?$/.test(hkiiText)) {
        return;
      }

      const hki = Number(hkiText);
      const hkii = Number(hkiiText);
      if (hki < 0 || hki > 10 || hkii < 0 || hkii > 10) return;

      annualCell.textContent = ((hki + 2 * hkii) / 3).toFixed(1);
      annualCell.classList.remove('highlight-error');
      annualCell.title = 'Điểm cả năm được tự động tính từ HKI và HKII.';
    }

    function handleScoreInput(cell) {
      const value = cell.textContent.trim();

      if (isValidScore(value)) {
        cell.classList.remove('highlight-error');
        cell.title = '';
        updateAnnualScore(cell.closest('tr'));
      } else {
        cell.classList.add('highlight-error');
        cell.title = 'Điểm không hợp lệ. Vui lòng nhập từ 0 đến 10.';
      }

      triggerAutoSave();
    }
    document.addEventListener('keydown', e => { const cell = e.target; if (cell.tagName !== 'TD' || !cell.isContentEditable) return; const row = cell.closest('tr'), tbody = cell.closest('tbody'); if (!tbody) return; const rows = Array.from(tbody.rows), ri = rows.indexOf(row), cells = Array.from(row.children), ci = cells.indexOf(cell); let next = null; switch (e.key) { case 'ArrowUp': if (ri > 0) next = rows[ri - 1].children[ci]; e.preventDefault(); break; case 'ArrowDown': case 'Enter': if (ri < rows.length - 1) next = rows[ri + 1].children[ci]; e.preventDefault(); break; case 'ArrowLeft': if (getSelection()?.toString() === '') for (let i = ci - 1; i >= 0; i--)if (cells[i].isContentEditable) { next = cells[i]; break; } if (next) e.preventDefault(); break; case 'ArrowRight': if (getSelection()?.toString() === '') for (let i = ci + 1; i < cells.length; i++)if (cells[i].isContentEditable) { next = cells[i]; break; } if (next) e.preventDefault(); break; }if (next?.isContentEditable) { next.focus(); const range = document.createRange(); range.selectNodeContents(next); const selection = window.getSelection(); selection.removeAllRanges(); selection.addRange(range); } });
  