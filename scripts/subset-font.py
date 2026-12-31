"""Zen Maru Gothic から、アプリに入れる字だけを抜き出して src/ui/fonts に置く。

入れる字を増やすときだけ使う。ふだんのビルドでは動かない。
    npm pack @fontsource/zen-maru-gothic を展開し、fonttools と brotli を入れてから
    python3 scripts/subset-font.py <展開先>/package/files src/ui/fonts
"""
import os
import shutil
import sys

from fontTools import subset

# 第2水準の漢字のうち、料理でよく使う物。第1水準は全部入れるので、重なっていてもよい
COOKING = (
    '炒餃茹椒蒟蒻鯖鰤鱧檸檬餡蕎麺葱茄韮鮭鯵鱈柚丼煮焼揚蒸炊漬和蛤蜊浅鰹鯛鰯鰆烏賊蛸蠣筍蓮根牛蒡椎茸榎'
    '糠糀麹醤噌酢辣酪搾挽叩炙燻焙粥飩麩餅饅饂燗薯蕷蕗菠薐薑蕪蕨薇苺柿桃梨栗鍋釜串甜滷鹵焗葡萄笹萵苣'
    '鱚鰈鰊鮪鮎鰻茗蜆豌鮃鮨'
)
SYMBOLS = '‹›〜・＋−×½¼⅓'


def jis_rows(first, last):
    chars = set()
    for row in range(first, last + 1):
        for cell in range(1, 95):
            try:
                chars.add(ord(bytes([row + 160, cell + 160]).decode('euc_jp')))
            except UnicodeDecodeError:
                pass
    return chars


def main(source, target):
    # 1〜8区は記号とかな、16〜47区は第1水準の漢字
    unicodes = jis_rows(1, 8) | jis_rows(16, 47) | {ord(c) for c in COOKING + SYMBOLS}
    for weight in ('500', '700'):
        options = subset.Options()
        options.flavor = 'woff2'
        options.layout_features = ['kern', 'ccmp']
        options.hinting = False
        # 著作権とライセンスの表示を残す
        options.name_IDs = ['*']
        font = subset.load_font(f'{source}/zen-maru-gothic-japanese-{weight}-normal.woff2', options)
        subsetter = subset.Subsetter(options)
        subsetter.populate(unicodes=unicodes)
        subsetter.subset(font)
        path = f'{target}/zen-maru-gothic-{weight}.woff2'
        subset.save_font(font, path, options)
        # 英数字は別のファイルに分かれている
        latin = f'{target}/zen-maru-gothic-latin-{weight}.woff2'
        shutil.copyfile(f'{source}/zen-maru-gothic-latin-{weight}-normal.woff2', latin)
        print(weight, os.path.getsize(path) + os.path.getsize(latin))


main(*sys.argv[1:])
