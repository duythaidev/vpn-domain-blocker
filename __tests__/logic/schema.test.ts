import { createAddDomainSchema, domainRuleSchema } from '@/lib/schema/domain.schema';

/**
 * Test cho Zod schema.
 *
 * Điểm cần kiểm chứng: schema KHÔNG tự viết lại luật validate, mà chỉ dịch mã lỗi
 * của `normalizeDomain` sang thông điệp tiếng Việt. Nếu ai đó "tối ưu" bằng cách
 * viết lại regex trong schema, các test này sẽ bắt được sự lệch pha.
 */

describe('domainRuleSchema', () => {
  it('trả về domain đã chuẩn hoá', () => {
    const result = domainRuleSchema.safeParse('https://WWW.Example.com/x');
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data).toBe('www.example.com');
  });

  it('thất bại với thông điệp tiếng Việt cho IP', () => {
    const result = domainRuleSchema.safeParse('8.8.8.8');
    expect(result.success).toBe(false);
    if (result.success) return;
    expect(result.error.issues[0]?.message).toContain('tên miền');
  });

  it('thất bại với thông điệp cho chuỗi rỗng', () => {
    const result = domainRuleSchema.safeParse('');
    expect(result.success).toBe(false);
    if (result.success) return;
    expect(result.error.issues[0]?.message).toContain('Chưa nhập');
  });

  it('thất bại với thông điệp cho ký tự ngoài ASCII', () => {
    const result = domainRuleSchema.safeParse('tiếngviệt.vn');
    expect(result.success).toBe(false);
    if (result.success) return;
    expect(result.error.issues[0]?.message).toContain('punycode');
  });
});

describe('createAddDomainSchema', () => {
  it('chấp nhận domain chưa có trong danh sách', async () => {
    const schema = createAddDomainSchema(['facebook.com']);
    const result = await schema.safeParseAsync({ input: 'tiktok.com' });
    expect(result.success).toBe(true);
  });

  it('từ chối domain đã có trong danh sách', async () => {
    const schema = createAddDomainSchema(['facebook.com']);
    const result = await schema.safeParseAsync({ input: 'facebook.com' });
    expect(result.success).toBe(false);
    if (result.success) return;
    expect(result.error.issues[0]?.message).toContain('đã có trong danh sách');
  });

  it('phát hiện trùng SAU KHI chuẩn hoá input', async () => {
    const schema = createAddDomainSchema(['facebook.com']);
    const result = await schema.safeParseAsync({ input: 'https://Facebook.com/feed' });
    expect(result.success).toBe(false);
  });

  it('schema phản ánh danh sách mới khi được tạo lại (cơ chế lazy resolver)', async () => {
    // Mô phỏng đúng cách AddDomainForm dùng: gọi lại factory ở mỗi lần validate.
    let existing = ['a.com'];
    const getSchema = (): ReturnType<typeof createAddDomainSchema> => createAddDomainSchema(existing);

    expect((await getSchema().safeParseAsync({ input: 'b.com' })).success).toBe(true);

    existing = ['a.com', 'b.com'];
    // Cùng input, nhưng danh sách đã đổi -> phải từ chối.
    expect((await getSchema().safeParseAsync({ input: 'b.com' })).success).toBe(false);
  });

  it('vẫn báo lỗi chuẩn hoá trước khi báo lỗi trùng', async () => {
    const schema = createAddDomainSchema(['facebook.com']);
    const result = await schema.safeParseAsync({ input: 'not a domain' });
    expect(result.success).toBe(false);
    if (result.success) return;
    // Thông điệp phải nói về định dạng, không phải về trùng lặp.
    expect(result.error.issues[0]?.message).not.toContain('đã có');
  });
});
