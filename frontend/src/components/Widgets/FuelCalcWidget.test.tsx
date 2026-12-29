import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/api/fetchWithAuth', () => ({
  fetchWithAuth: vi.fn().mockResolvedValue({
    ok: true,
    headers: new Headers(),
    json: async () => ({ entries: [] }),
  }),
}));

import FuelCalcWidget from './FuelCalcWidget';

describe('FuelCalcWidget', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('calculates km/L, baht/km, liters, and L/100km from refuel inputs', () => {
    render(<FuelCalcWidget />);

    fireEvent.change(screen.getByLabelText('เติมไป (บาท)'), { target: { value: '1000' } });
    fireEvent.change(screen.getByLabelText('ราคาน้ำมัน (บาท/ลิตร)'), { target: { value: '40' } });
    fireEvent.change(screen.getByLabelText('ระยะทาง (กม.)'), { target: { value: '400' } });

    // 1000 / 40 = 25 L -> 400 / 25 = 16.00 km/L, 2.50 baht/km, 6.3 L/100km
    expect(screen.getByText('16.00')).toBeInTheDocument();
    expect(screen.getByText('2.50 ฿')).toBeInTheDocument();
    expect(screen.getByText('25.00 L')).toBeInTheDocument();
    expect(screen.getByText('6.3')).toBeInTheDocument();
    expect(screen.getByText('ประหยัดมาก')).toBeInTheDocument();
  });

  it('switches to trip cost mode and calculates total cost and fuel needed', () => {
    render(<FuelCalcWidget />);

    fireEvent.click(screen.getByRole('radio', { name: 'ค่าเดินทาง' }));
    fireEvent.change(screen.getByLabelText('ระยะทางที่จะวิ่ง (กม.)'), { target: { value: '200' } });
    fireEvent.change(screen.getByLabelText('รถกินน้ำมัน (กม./ลิตร)'), { target: { value: '10' } });
    fireEvent.change(screen.getByLabelText('ราคาน้ำมัน (บาท/ลิตร)'), { target: { value: '35' } });

    // 200 / 10 = 20 L -> 20 * 35 = 700 THB, 3.50 baht/km
    expect(screen.getByText('700.00')).toBeInTheDocument();
    expect(screen.getByText('20.00 L')).toBeInTheDocument();
    expect(screen.getByText('3.50 ฿')).toBeInTheDocument();
  });

  it('saves a record with a note, shows average, and deletes it', () => {
    render(<FuelCalcWidget />);

    fireEvent.change(screen.getByLabelText('เติมไป (บาท)'), { target: { value: '1000' } });
    fireEvent.change(screen.getByLabelText('ราคาน้ำมัน (บาท/ลิตร)'), { target: { value: '40' } });
    fireEvent.change(screen.getByLabelText('ระยะทาง (กม.)'), { target: { value: '400' } });
    fireEvent.change(screen.getByLabelText('โน้ตบันทึกน้ำมัน'), { target: { value: 'ปตท. รังสิต' } });

    fireEvent.click(screen.getByRole('button', { name: 'บันทึก' }));

    expect(screen.getByText('ประวัติที่บันทึก')).toBeInTheDocument();
    expect(screen.getByText(/เฉลี่ย 16\.00 กม\.\/ล\./)).toBeInTheDocument();
    expect(screen.getByText(/ปตท\. รังสิต/)).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText('ลบรายการนี้'));
    expect(screen.queryByText('ประวัติที่บันทึก')).not.toBeInTheDocument();
  });

  it('clears inputs when pressing the reset button', () => {
    render(<FuelCalcWidget />);

    fireEvent.change(screen.getByLabelText('เติมไป (บาท)'), { target: { value: '500' } });
    fireEvent.change(screen.getByLabelText('ระยะทาง (กม.)'), { target: { value: '200' } });
    fireEvent.click(screen.getByLabelText('ล้างค่าคำนวณ'));

    expect(screen.getByLabelText('เติมไป (บาท)')).toHaveValue('');
    expect(screen.getByLabelText('ระยะทาง (กม.)')).toHaveValue('');
  });
});
