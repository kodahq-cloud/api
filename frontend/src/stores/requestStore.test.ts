import { describe, it, expect, beforeEach } from 'vitest';
import { useRequestStore, getRequestComparableSnapshot, ApiRequestItem } from './requestStore';

describe('requestStore', () => {
  beforeEach(() => {
    useRequestStore.setState({
      pristineSnapshots: {},
      pristineEntities: {},
      untouchedTabId: null,
      requestedEntityTarget: null,
    });
  });

  it('marks request as dirty when pathParams are added, modified, or toggled', () => {
    const baseReq: ApiRequestItem = {
      id: 'req-1',
      name: 'Get User By ID',
      method: 'GET',
      url: 'https://api.example.com/users/:id',
      params: [],
      pathParams: [
        { id: 'pp-1', key: 'id', value: '100', enabled: true },
      ],
      headers: [],
      authType: 'none',
      bodyType: 'none',
      bodyContent: '',
    };

    const { setPristineSnapshot, isRequestDirty } = useRequestStore.getState();
    setPristineSnapshot(baseReq.id, baseReq);

    // Pristine state should not be dirty
    expect(isRequestDirty(baseReq)).toBe(false);

    // Modify path param value
    const modifiedVal: ApiRequestItem = {
      ...baseReq,
      pathParams: [
        { id: 'pp-1', key: 'id', value: '200', enabled: true },
      ],
    };
    expect(isRequestDirty(modifiedVal)).toBe(true);

    // Modify path param enabled state
    const modifiedEnabled: ApiRequestItem = {
      ...baseReq,
      pathParams: [
        { id: 'pp-1', key: 'id', value: '100', enabled: false },
      ],
    };
    expect(isRequestDirty(modifiedEnabled)).toBe(true);

    // Revert back to original value
    const reverted: ApiRequestItem = {
      ...baseReq,
      pathParams: [
        { id: 'pp-1', key: 'id', value: '100', enabled: true },
      ],
    };
    expect(isRequestDirty(reverted)).toBe(false);
  });

  it('generates accurate snapshot comparison including pathParams', () => {
    const reqA: ApiRequestItem = {
      id: 'req-2',
      name: 'Search Users',
      method: 'GET',
      url: 'https://api.example.com/orgs/:orgId/users/:userId',
      params: [],
      pathParams: [
        { id: 'p1', key: 'orgId', value: 'org_abc', enabled: true },
        { id: 'p2', key: 'userId', value: 'user_xyz', enabled: true },
      ],
      headers: [],
      authType: 'none',
      bodyType: 'none',
      bodyContent: '',
    };

    const snapA = getRequestComparableSnapshot(reqA);
    expect(snapA).toContain('org_abc');
    expect(snapA).toContain('user_xyz');

    const reqB: ApiRequestItem = {
      ...reqA,
      pathParams: [
        { id: 'p1', key: 'orgId', value: 'org_abc', enabled: true },
        { id: 'p2', key: 'userId', value: 'user_changed', enabled: true },
      ],
    };

    const snapB = getRequestComparableSnapshot(reqB);
    expect(snapA).not.toEqual(snapB);
  });
});
