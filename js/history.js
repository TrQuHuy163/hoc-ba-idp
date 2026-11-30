
(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);

  let supabaseClient;
  let currentUser = null;
  let allDocuments = [];

  function showError(message) {
    if (window.Swal) {
      Swal.fire({
        icon: 'error',
        title: 'Không thể thực hiện',
        text: message
      });
    } else {
      alert(message);
    }
  }

  function formatDate(value) {
    if (!value) return 'Không rõ ngày lưu';

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) {
      return 'Không rõ ngày lưu';
    }

    return date.toLocaleString('vi-VN', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  }

  // Xóa một học bạ
  async function deleteDocument(doc) {
    const result = await Swal.fire({
      icon: 'warning',
      title: 'Xóa học bạ này?',
      text: `Bạn có chắc muốn xóa học bạ của ${doc.student_info?.ho_ten || 'học sinh này'} không?`,
      showCancelButton: true,
      confirmButtonText: 'Xóa học bạ',
      cancelButtonText: 'Hủy',
      confirmButtonColor: '#FF3B30'
    });

    if (!result.isConfirmed) return;

    const { data, error } = await supabaseClient
      .from('ocr_history')
      .delete()
      .eq('id', doc.id)
      .eq('user_id', currentUser.id)
      .select('id');

    if (error) {
      showError(error.message);
      return;
    }

    if (!data || data.length === 0) {
      showError('Không tìm thấy bản ghi hoặc bạn không có quyền xóa.');
      return;
    }

    Swal.fire({
      icon: 'success',
      title: 'Đã xóa học bạ',
      timer: 1200,
      showConfirmButton: false
    });

    await loadHistory();
  }

  // Xóa toàn bộ lịch sử của tài khoản hiện tại
  async function deleteAllHistory() {
    if (!allDocuments.length) {
      Swal.fire('Thông báo', 'Không có lịch sử để xóa.', 'info');
      return;
    }

    const result = await Swal.fire({
      icon: 'warning',
      title: 'Xóa toàn bộ lịch sử?',
      text: `Bạn sắp xóa ${allDocuments.length} bản ghi. Thao tác này không thể hoàn tác!`,
      showCancelButton: true,
      confirmButtonText: 'Xóa tất cả',
      cancelButtonText: 'Hủy',
      confirmButtonColor: '#FF3B30'
    });

    if (!result.isConfirmed) return;

    const { data, error } = await supabaseClient
      .from('ocr_history')
      .delete()
      .eq('user_id', currentUser.id)
      .select('id');

    if (error) {
      showError(error.message);
      return;
    }

    if (!data || data.length === 0) {
      showError('Không có bản ghi nào được xóa. Hãy kiểm tra quyền truy cập Supabase.');
      return;
    }

    Swal.fire({
      icon: 'success',
      title: 'Đã xóa lịch sử',
      text: `Đã xóa ${data.length} bản ghi.`,
      timer: 1500,
      showConfirmButton: false
    });

    await loadHistory();
  }

  function renderDocuments(documents) {
    const list = $('historyList');

    $('loadingState').classList.add('hidden');
    list.replaceChildren();

    $('recordCount').textContent = `${documents.length} bản ghi`;

    if (!documents.length) {
      $('emptyState').classList.remove('hidden');
      return;
    }

    $('emptyState').classList.add('hidden');

    documents.forEach((doc) => {
      const info = doc.student_info || {};

      const card = document.createElement('article');
      card.className = 'history-card border border-[#E5E5EA] rounded-2xl p-4 bg-white';

      const heading = document.createElement('div');
      heading.className = 'flex items-start justify-between gap-3';

      const details = document.createElement('div');
      details.className = 'min-w-0';

      const name = document.createElement('h4');
      name.className = 'font-semibold text-[15px] break-words';
      name.textContent = info.ho_ten || 'Chưa có tên học sinh';

      const meta = document.createElement('p');
      meta.className = 'text-[12px] text-[#86868B] mt-1';
      meta.textContent = `Lớp ${info.lop || '—'} · Năm học ${info.nam_hoc || '—'}${info.ban ? ` · ${info.ban}` : ''}`;

      details.append(name, meta);

      const icon = document.createElement('span');
      icon.className = 'w-10 h-10 shrink-0 rounded-xl bg-[#F5F5F7] text-[#0071E3] flex items-center justify-center';
      icon.innerHTML = '<i class="fa-regular fa-file-lines"></i>';

      heading.append(details, icon);

      const footer = document.createElement('div');
      footer.className = 'mt-4 pt-3 border-t border-[#F0F0F2] flex items-center justify-between gap-3';

      const date = document.createElement('span');
      date.className = 'text-[11px] text-[#86868B]';
      date.textContent = formatDate(doc.created_at);

      const actions = document.createElement('div');
      actions.className = 'flex items-center gap-3';

      const open = document.createElement('button');
      open.type = 'button';
      open.className = 'text-[13px] font-semibold text-[#0071E3]';
      open.textContent = 'Mở học bạ';

      open.addEventListener('click', () => {
        window.location.href = `/result?id=${encodeURIComponent(doc.id)}`;
      });

      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'text-[13px] font-semibold text-[#FF3B30] hover:text-red-700';
      remove.textContent = 'Xóa';

      remove.addEventListener('click', () => deleteDocument(doc));

      actions.append(open, remove);
      footer.append(date, actions);

      card.append(heading, footer);
      list.append(card);
    });
  }

  function applySearch() {
    const keyword = ($('searchInput').value || '')
      .trim()
      .toLocaleLowerCase('vi');

    if (!keyword) {
      renderDocuments(allDocuments);
      return;
    }

    const filtered = allDocuments.filter((doc) => {
      const info = doc.student_info || {};

      return [info.ho_ten, info.lop, info.nam_hoc, info.ban]
        .filter(Boolean)
        .join(' ')
        .toLocaleLowerCase('vi')
        .includes(keyword);
    });

    renderDocuments(filtered);
  }

  async function loadHistory() {
    $('loadingState').classList.remove('hidden');
    $('emptyState').classList.add('hidden');
    $('historyList').replaceChildren();

    const { data, error } = await supabaseClient
    .from('ocr_history')
    .select('id, student_info, created_at')
    .eq('user_id', currentUser.id)
    .is('deleted_at', null)
    .order('created_at', { ascending: false });

    if (error) {
      $('loadingState').classList.add('hidden');
      showError(error.message);
      return;
    }

    allDocuments = Array.isArray(data) ? data : [];
    applySearch();
  }

  async function init() {
    if (!window.supabase || typeof SUPABASE_CONFIG === 'undefined' ||
        !SUPABASE_CONFIG.URL || !SUPABASE_CONFIG.KEY) {
      $('loadingState').classList.add('hidden');
      showError('Không tìm thấy cấu hình Supabase.');
      return;
    }

    supabaseClient = window.supabase.createClient(
      SUPABASE_CONFIG.URL,
      SUPABASE_CONFIG.KEY
    );

    const { data, error } = await supabaseClient.auth.getSession();

    if (error) {
      $('loadingState').classList.add('hidden');
      showError(error.message);
      return;
    }

    currentUser = data?.session?.user || null;

    if (!currentUser) {
      await Swal.fire({
        icon: 'warning',
        title: 'Yêu cầu đăng nhập',
        text: 'Bạn cần đăng nhập để xem lịch sử học bạ.',
        confirmButtonText: 'Về trang chủ'
      });

      window.location.href = '/';
      return;
    }

    $('loginBtn').classList.add('hidden');
    $('userInfo').classList.remove('hidden');
    $('userInfo').classList.add('flex');

    $('userEmail').textContent = (currentUser.email || '').split('@')[0];
    $('userAvatar').textContent = (currentUser.email || 'U').charAt(0).toUpperCase();

    await loadHistory();

    supabaseClient.auth.onAuthStateChange((_event, session) => {
      currentUser = session?.user || null;

      if (!currentUser) {
        window.location.href = '/';
      }
    });
  }

  $('searchInput').addEventListener('input', applySearch);
  $('refreshBtn').addEventListener('click', loadHistory);
  $('deleteAllBtn').addEventListener('click', deleteAllHistory);

  $('historyLogoutBtn').addEventListener('click', async () => {
    const result = await Swal.fire({
      icon: 'question',
      title: 'Đăng xuất?',
      text: 'Bạn có muốn đăng xuất khỏi EduScan không?',
      showCancelButton: true,
      confirmButtonText: 'Đăng xuất',
      cancelButtonText: 'Hủy',
      confirmButtonColor: '#0071E3'
    });

    if (!result.isConfirmed) return;

    const { error } = await supabaseClient.auth.signOut();

    if (error) showError(error.message);
    else window.location.href = '/';
  });

  document.addEventListener('DOMContentLoaded', init);
})();
