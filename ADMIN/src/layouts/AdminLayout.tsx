import { matchPath, Outlet, useLocation } from 'react-router-dom';

import Sidebar from './Sidebar';
import Header from './Header';
import { AdminNotificationProvider } from '../contexts/AdminNotificationContext';

interface HeaderRouteMeta {
  pattern: string;
  title: string;
  subtitle: string;
}

const HEADER_ROUTES: HeaderRouteMeta[] = [
  {
    pattern: '/dashboard',
    title: 'Dashboard',
    subtitle: 'Tổng quan hoạt động kinh doanh của cửa hàng',
  },
  {
    pattern: '/orders/:id',
    title: 'Chi tiết đơn hàng',
    subtitle: 'Theo dõi trạng thái xử lý, thanh toán và lịch sử đơn hàng',
  },
  {
    pattern: '/orders',
    title: 'Quản lý đơn hàng',
    subtitle: 'Theo dõi đơn hàng, trạng thái xử lý và tình hình thanh toán',
  },
  {
    pattern: '/payments',
    title: 'Quản lý thanh toán',
    subtitle: 'Theo dõi giao dịch, đối soát và xử lý hoàn tiền',
  },
  {
    pattern: '/coupons',
    title: 'Khuyến mãi & Mã giảm giá',
    subtitle: 'Quản lý chương trình ưu đãi và lượt sử dụng mã giảm giá',
  },
  {
    pattern: '/customers/:id',
    title: 'Chi tiết khách hàng',
    subtitle: 'Hồ sơ tài khoản và lịch sử mua hàng của khách hàng',
  },
  {
    pattern: '/customers',
    title: 'Khách hàng',
    subtitle: 'Quản lý danh sách và trạng thái tài khoản khách hàng',
  },
  {
    pattern: '/reviews',
    title: 'Đánh giá sản phẩm',
    subtitle: 'Kiểm duyệt và phản hồi đánh giá từ khách hàng',
  },
  {
    pattern: '/admin/reviews/:id',
    title: 'Chi tiết đánh giá',
    subtitle: 'Xem nội dung chi tiết và xử lý đánh giá sản phẩm',
  },
  {
    pattern: '/conversations',
    title: 'Hội thoại khách hàng',
    subtitle: 'Chăm sóc và hỗ trợ khách hàng theo thời gian thực',
  },
  {
    pattern: '/announcements',
    title: 'Thông báo gửi khách',
    subtitle: 'Quản lý thông báo và chiến dịch truyền thông tới khách hàng',
  },
  {
    pattern: '/products/new',
    title: 'Thêm sản phẩm mới',
    subtitle: 'Khởi tạo thông tin sản phẩm gia dụng mới trên hệ thống',
  },
  {
    pattern: '/products/:id/edit',
    title: 'Chỉnh sửa sản phẩm',
    subtitle: 'Cập nhật thông tin, giá bán và mô tả sản phẩm',
  },
  {
    pattern: '/products/:id',
    title: 'Chi tiết sản phẩm',
    subtitle: 'Xem thông số, biến thể và tình trạng kinh doanh sản phẩm',
  },
  {
    pattern: '/products',
    title: 'Quản lý sản phẩm',
    subtitle: 'Quản lý danh sách sản phẩm kinh doanh trên cửa hàng',
  },
  {
    pattern: '/categories',
    title: 'Danh mục sản phẩm',
    subtitle: 'Tổ chức phân loại danh mục thiết bị gia dụng',
  },
  {
    pattern: '/brands',
    title: 'Thương hiệu',
    subtitle: 'Quản lý danh sách thương hiệu và nhà sản xuất',
  },
  {
    pattern: '/attributes',
    title: 'Thuộc tính sản phẩm',
    subtitle: 'Thiết lập thuộc tính cấu hình cho các dòng sản phẩm',
  },
  {
    pattern: '/attribute-values',
    title: 'Giá trị thuộc tính',
    subtitle: 'Quản lý các giá trị chi tiết thuộc từng thuộc tính',
  },
  {
    pattern: '/product-variants',
    title: 'Biến thể sản phẩm',
    subtitle: 'Quản lý SKU, giá bán và tồn kho từng biến thể',
  },
  {
    pattern: '/variant-attributes',
    title: 'Thuộc tính biến thể',
    subtitle: 'Liên kết thuộc tính hiển thị cho từng biến thể sản phẩm',
  },
  {
    pattern: '/product-media',
    title: 'Thư viện hình ảnh',
    subtitle: 'Quản lý hình ảnh hiển thị cho sản phẩm',
  },
  {
    pattern: '/inventory',
    title: 'Kho hàng & Tồn kho',
    subtitle: 'Theo dõi số lượng tồn kho và cảnh báo sản phẩm sắp hết',
  },
  {
    pattern: '/notifications',
    title: 'Thông báo quản trị',
    subtitle: 'Trung tâm thông báo đơn hàng, thanh toán và kho hàng',
  },
  {
    pattern: '/profile',
    title: 'Hồ sơ cá nhân',
    subtitle: 'Quản lý thông tin tài khoản và bảo mật quản trị viên',
  },
  {
    pattern: '/settings',
    title: 'Cài đặt hệ thống',
    subtitle: 'Thiết lập cấu hình vận hành hệ thống quản trị',
  },
];

function resolveHeaderMeta(pathname: string): {
  title: string;
  subtitle: string;
} {
  for (const route of HEADER_ROUTES) {
    if (matchPath({ path: route.pattern, end: true }, pathname)) {
      return { title: route.title, subtitle: route.subtitle };
    }
  }

  return {
    title: 'Trang quản trị',
    subtitle: 'Hệ thống quản trị cửa hàng gia dụng',
  };
}

export default function AdminLayout() {
  const { pathname } = useLocation();
  const headerMeta = resolveHeaderMeta(pathname);

  return (
    <AdminNotificationProvider>
      <div className="flex h-dvh w-full overflow-hidden bg-bg-app text-text-primary">
        <Sidebar />

        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          <Header title={headerMeta.title} subtitle={headerMeta.subtitle} />

          <main
            id="main-content"
            className="min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto"
          >
            <Outlet />
          </main>
        </div>
      </div>
    </AdminNotificationProvider>
  );
}
