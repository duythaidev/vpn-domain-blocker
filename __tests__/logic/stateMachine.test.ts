import {
  canTransition,
  describeStatus,
  initialVpnState,
  isActive,
  isBusy,
  reconcile,
  vpnReducer,
  type VpnMachineState,
} from '@/lib/vpn/stateMachine';
import type { VpnStatus } from '@/modules/domain-blocker/src/types';

/**
 * Test cho máy trạng thái VPN.
 *
 * Giá trị của việc tách reducer thuần nằm ở đây: ta kiểm chứng được TOÀN BỘ ma trận
 * chuyển trạng thái, kể cả các tổ hợp hiếm gặp (sự kiện đến muộn, native báo lỗi
 * khi đang chuyển), mà không cần máy thật hay native module.
 */

const ALL_STATUSES: VpnStatus[] = ['stopped', 'starting', 'running', 'stopping', 'error'];

function stateOf(status: VpnStatus): VpnMachineState {
  return { status, revision: 1 };
}

describe('canTransition — ma trận chuyển trạng thái', () => {
  it('chỉ được vào running từ starting', () => {
    expect(canTransition('starting', 'running')).toBe(true);
    expect(canTransition('stopped', 'running')).toBe(false);
    expect(canTransition('stopping', 'running')).toBe(false);
  });

  it('mọi trạng thái đều có thể về stopped (hệ thống có thể kill bất cứ lúc nào)', () => {
    for (const status of ALL_STATUSES) {
      expect(canTransition(status, 'stopped')).toBe(true);
    }
  });

  it('mọi trạng thái đều có thể chuyển sang error', () => {
    for (const status of ALL_STATUSES) {
      expect(canTransition(status, 'error')).toBe(true);
    }
  });

  it('không nhảy thẳng từ stopped sang stopping', () => {
    expect(canTransition('stopped', 'stopping')).toBe(false);
  });
});

describe('vpnReducer — thao tác của người dùng', () => {
  it('USER_START đưa stopped -> starting', () => {
    const next = vpnReducer(initialVpnState, { type: 'USER_START' });
    expect(next.status).toBe('starting');
  });

  it('USER_START khi đang running là no-op', () => {
    const running = stateOf('running');
    expect(vpnReducer(running, { type: 'USER_START' })).toBe(running);
  });

  it('USER_STOP đưa running -> stopping', () => {
    const next = vpnReducer(stateOf('running'), { type: 'USER_STOP' });
    expect(next.status).toBe('stopping');
  });

  it('USER_STOP khi đã stopped là no-op', () => {
    const stopped = stateOf('stopped');
    expect(vpnReducer(stopped, { type: 'USER_STOP' })).toBe(stopped);
  });
});

describe('vpnReducer — sự kiện từ native là nguồn sự thật', () => {
  it('native báo running thì state phải là running', () => {
    const next = vpnReducer(stateOf('starting'), {
      type: 'NATIVE_STATUS',
      payload: { status: 'running', at: 100 },
    });
    expect(next.status).toBe('running');
    expect(next.startedAt).toBeDefined();
  });

  it('native báo stopped trong khi JS đang nghĩ là running -> phải tin native', () => {
    // Tình huống thật: hệ thống kill VPN service khi app ở background.
    const next = vpnReducer(stateOf('running'), {
      type: 'NATIVE_STATUS',
      payload: { status: 'stopped', at: 200 },
    });
    expect(next.status).toBe('stopped');
  });

  it('giữ nguyên startedAt khi native báo running nhiều lần', () => {
    const first = vpnReducer(stateOf('starting'), {
      type: 'NATIVE_STATUS',
      payload: { status: 'running', at: 100 },
    });
    const second = vpnReducer(first, {
      type: 'NATIVE_STATUS',
      payload: { status: 'running', at: 300 },
    });
    expect(second.startedAt).toBe(first.startedAt);
  });

  it('ghi lại errorCode và message khi có lỗi', () => {
    const next = vpnReducer(stateOf('starting'), {
      type: 'NATIVE_STATUS',
      payload: { status: 'error', errorCode: 'PERMISSION_DENIED', message: 'bị từ chối', at: 5 },
    });
    expect(next.errorCode).toBe('PERMISSION_DENIED');
    expect(next.errorMessage).toBe('bị từ chối');
  });
});

describe('vpnReducer — RECONCILE chống sự kiện đến muộn', () => {
  it('bỏ qua sự kiện cũ hơn revision hiện tại', () => {
    const current: VpnMachineState = { status: 'running', revision: 500 };
    const next = vpnReducer(current, {
      type: 'RECONCILE',
      payload: { status: 'stopped', at: 100 },
    });
    // Không được để một sự kiện cũ ghi đè trạng thái mới hơn.
    expect(next).toBe(current);
  });

  it('nhận sự kiện mới hơn revision hiện tại', () => {
    const current: VpnMachineState = { status: 'running', revision: 500 };
    const next = vpnReducer(current, {
      type: 'RECONCILE',
      payload: { status: 'stopped', at: 600 },
    });
    expect(next.status).toBe('stopped');
  });

  it('NATIVE_STATUS (đẩy trực tiếp) luôn được áp dụng, không so revision', () => {
    const current: VpnMachineState = { status: 'running', revision: 500 };
    const next = vpnReducer(current, {
      type: 'NATIVE_STATUS',
      payload: { status: 'error', errorCode: 'SERVICE_KILLED', at: 1 },
    });
    expect(next.status).toBe('error');
  });
});

describe('vpnReducer — PERMISSION_REVOKED', () => {
  it('chuyển sang error với đúng mã lỗi', () => {
    const next = vpnReducer(stateOf('running'), { type: 'PERMISSION_REVOKED' });
    expect(next.status).toBe('error');
    expect(next.errorCode).toBe('PERMISSION_REVOKED');
  });
});

describe('reconcile', () => {
  it('hợp nhất trạng thái JS với dữ liệu native khi mở app', () => {
    const persisted: VpnMachineState = { status: 'running', revision: 0 };
    const next = reconcile(persisted, { status: 'stopped', at: 10 });
    expect(next.status).toBe('stopped');
  });
});

describe('cờ suy ra: isBusy / isActive', () => {
  it('isBusy đúng với starting và stopping', () => {
    expect(isBusy('starting')).toBe(true);
    expect(isBusy('stopping')).toBe(true);
    expect(isBusy('running')).toBe(false);
    expect(isBusy('stopped')).toBe(false);
    expect(isBusy('error')).toBe(false);
  });

  it('isActive đúng với running và starting', () => {
    expect(isActive('running')).toBe(true);
    expect(isActive('starting')).toBe(true);
    expect(isActive('stopping')).toBe(false);
  });
});

describe('describeStatus — nhãn cho UI', () => {
  it('trả về nhãn và tone khác nhau cho từng trạng thái', () => {
    expect(describeStatus(stateOf('running')).tone).toBe('ok');
    expect(describeStatus(stateOf('starting')).tone).toBe('warn');
    expect(describeStatus(stateOf('stopped')).tone).toBe('neutral');
    expect(describeStatus(stateOf('error')).tone).toBe('danger');
  });

  it('hiển thị thông điệp lỗi cụ thể khi có', () => {
    const state: VpnMachineState = {
      status: 'error',
      revision: 1,
      errorMessage: 'Quyền VPN đã bị thu hồi',
    };
    expect(describeStatus(state).detail).toBe('Quyền VPN đã bị thu hồi');
  });
});

describe('vpnReducer — chuỗi hành vi thực tế', () => {
  it('bật -> chạy -> tắt diễn ra đúng thứ tự trạng thái', () => {
    let state = initialVpnState;

    state = vpnReducer(state, { type: 'USER_START' });
    expect(state.status).toBe('starting');

    state = vpnReducer(state, {
      type: 'NATIVE_STATUS',
      payload: { status: 'running', at: 10 },
    });
    expect(state.status).toBe('running');

    state = vpnReducer(state, { type: 'USER_STOP' });
    expect(state.status).toBe('stopping');

    state = vpnReducer(state, {
      type: 'NATIVE_STATUS',
      payload: { status: 'stopped', at: 20 },
    });
    expect(state.status).toBe('stopped');
  });

  it('bật thất bại do thiếu quyền -> error -> thử lại được', () => {
    let state = initialVpnState;
    state = vpnReducer(state, { type: 'USER_START' });
    state = vpnReducer(state, {
      type: 'NATIVE_STATUS',
      payload: { status: 'error', errorCode: 'PERMISSION_DENIED', at: 10 },
    });
    expect(state.status).toBe('error');

    // Sau khi người dùng cấp quyền, phải bật lại được.
    state = vpnReducer(state, { type: 'USER_START' });
    expect(state.status).toBe('starting');
  });
});
