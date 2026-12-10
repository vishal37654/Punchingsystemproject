"""Regenerates the synthetic workbook fixtures.

    python -I generate.py

Synthetic employees only. The real workbook (`CANTEEN PUNCHING DETAILS.xlsx`)
holds personal data and must never be used as a fixture or committed.

Both sheets mirror the real file's quirks exactly, because those quirks are what
the import has to survive:

  * CONTRACT LIST has a blank row 1, headers on row 2, and a blank column A.
  * Card Number arrives as a NUMBER, so the import must stringify it rather than
    let a leading zero disappear.
  * EXECUTIVES has headers on row 1 and two columns both named "Punch Type"
    (source columns J and M); column J is empty in the real file.
  * EXECUTIVES "Employee No" carries leading whitespace.

PRD 13.2 lists fifteen required fixtures. Four exist so far; add the rest as the
import work reaches them.
"""

import datetime as dt

from openpyxl import Workbook

CONTRACT_HEADERS = [None, 'Sr.No.', 'Card Number', 'Employee Code', 'Employee No. (Custom Field 1)',
                    'Employee Name', 'Department', 'Category', 'Contractor', 'Swipe Date', 'Swipe Time', 'Door']
EXEC_HEADERS = ['Punch date', 'Version', 'Employee No', 'Old Emp. No', 'Employee Name', 'Dept Code',
                'Start Time', 'Process Date', 'Process Status', 'Punch Type', 'Clock No', 'Punched@PA', 'Punch Type']

PEOPLE = [
    ('0045678', 'EMP-0001', 'ASHA SYNTHETIC',  'MOULDING EL', 'Third Party Contract Labour', 'BISMILLA ENTERPRISES_EF'),
    ('0045679', 'EMP-0002', 'BHARAT TESTCASE', 'ASSEMBLY A',  'Third Party Contract Labour', 'BISMILLA ENTERPRISES_EF'),
    ('0045680', 'EMP-0003', 'CHANDRA FIXTURE', 'MOULDING EL', 'Apprentice',                  'SAMPLE LABOUR CO_EF'),
]
DOORS = ['ALFD ENR CANTEEN 1', 'ALFD ENR CANTEEN 2']


def contract_sheet(ws, rows=9, bad_dates=False):
    ws.append([None] * len(CONTRACT_HEADERS))
    ws.append(CONTRACT_HEADERS)
    for i in range(rows):
        card, code, name, dept, category, contractor = PEOPLE[i % len(PEOPLE)]
        day = dt.date(2026, 12, 1 + (i % 3))
        ws.append([
            None,
            i + 1,
            int(card),
            code,
            f'CF{code[-4:]}',
            name,
            dept,
            category,
            contractor,
            'not-a-date' if bad_dates else dt.datetime(day.year, day.month, day.day),
            '99:99' if bad_dates else dt.time(9, 5 + i),
            DOORS[i % len(DOORS)],
        ])


def exec_sheet(ws, rows=9, bad_dates=False):
    ws.append(EXEC_HEADERS)
    for i in range(rows):
        _, code, name, _, _, _ = PEOPLE[i % len(PEOPLE)]
        day = dt.date(2026, 12, 8 + (i % 2))
        ws.append([
            'nope' if bad_dates else dt.datetime(day.year, day.month, day.day),
            '01',
            f'  12274{i}',
            f'466{i}',
            name,
            'F21',
            dt.time(2, 34),
            None,
            'X',
            '',
            '888',
            '1070',
            'System Upload (Through Clock)',
        ])


def build(path, contract=True, execs=True, bad_dates=False, drop_header=None):
    wb = Workbook()
    wb.remove(wb.active)
    if contract:
        ws = wb.create_sheet('CONTRACT LIST')
        contract_sheet(ws, bad_dates=bad_dates)
        if drop_header:
            for cell in ws[2]:
                if cell.value == drop_header:
                    cell.value = None
    if execs:
        exec_sheet(wb.create_sheet('EXECUTIVES ASSOCIATES APPRENTIC'))
    wb.save(path)
    print('wrote', path)


if __name__ == '__main__':
    build('synthetic-valid.xlsx')
    build('missing-sheet.xlsx', execs=False)
    build('invalid-dates.xlsx', bad_dates=True)
    build('missing-header.xlsx', drop_header='Swipe Date')
