// @raw —— 原样拼接（缩进即产物缩进），构建脚本剥掉本行、不再缩进
		exports.name = name;
		exports.inject = inject;
		exports.apply = apply;
		exports.__test = __test;
		return module.exports;
	},
});
